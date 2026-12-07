// ---------------------------------------------------------------------------
// EXCEL MAKER
// Turns a report description (see reportSpec.js) into a real .xlsx file.
//
//  - numbers are stored as numbers and dates as dates (not as text), so Excel can add them up
//  - the header row is frozen and has filter buttons
//  - totals are real =SUM() formulas (with the answer saved inside, so every viewer shows it)
//  - there is one "Summary" sheet and one sheet per table
//
// An .xlsx file is a zip of small XML files, so this uses only `jszip`.
// ---------------------------------------------------------------------------
const JSZip = require('jszip');
const { normalizeReport, excelSerial, formatCell, isNumericType, isDateType } = require('./reportSpec');

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// ---------- small helpers ----------
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
// characters XML is not allowed to contain (a stray control character would make Excel refuse the file)
// eslint-disable-next-line no-control-regex
const XML_ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

function xml(text) {
  return String(text)
    .replace(XML_ILLEGAL, '')
    .replace(LONE_SURROGATE, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const MAX_CELL_TEXT = 32000; // Excel allows 32,767 characters in one cell
const clip = (s) => (s.length > MAX_CELL_TEXT ? `${s.slice(0, MAX_CELL_TEXT - 1)}…` : s);

// 1 -> A, 26 -> Z, 27 -> AA
function colLetter(n) {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

// Excel sheet names: at most 31 characters, none of  \ / ? * [ ] :  and not starting/ending with an apostrophe
function sheetName(wanted, used) {
  let base = String(wanted || 'Sheet')
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^'+|'+$/g, '')
    .trim();
  if (!base) base = 'Sheet';
  base = base.slice(0, 31);
  let name = base;
  let n = 2;
  while (used.has(name.toLowerCase())) {
    const suffix = ` ${n++}`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(name.toLowerCase());
  return name;
}

// ---------- styles ----------
const NUM_FORMATS = {
  int: { id: 3 }, // #,##0
  number: { id: 4 }, // #,##0.00
  hours: { id: 2 }, // 0.00
  money: { code: '"Rs "#,##0.00;[Red]-"Rs "#,##0.00' },
  percent: { code: '0.0"%"' },
  date: { code: 'dd mmm yyyy' },
  datetime: { code: 'dd mmm yyyy hh:mm' },
};

class Styles {
  constructor() {
    this.fonts = [];
    this.fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
    this.borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
    this.customFormats = []; // format codes, in the order they were added
    this.xfs = [];
    this.cache = new Map();
    this.get({}); // style 0 is the plain default
  }

  indexIn(list, item) {
    const i = list.indexOf(item);
    if (i >= 0) return i;
    list.push(item);
    return list.length - 1;
  }

  numFmtId(type) {
    const def = NUM_FORMATS[type];
    if (!def) return 0;
    if (def.id !== undefined) return def.id;
    let i = this.customFormats.indexOf(def.code);
    if (i < 0) {
      this.customFormats.push(def.code);
      i = this.customFormats.length - 1;
    }
    return 164 + i;
  }

  // opts: { type, bold, italic, size, color, fill, align, borderTop, borderBottom, wrap }
  get(opts = {}) {
    const key = JSON.stringify(opts);
    if (this.cache.has(key)) return this.cache.get(key);

    const font =
      '<font>' +
      (opts.bold ? '<b/>' : '') +
      (opts.italic ? '<i/>' : '') +
      `<sz val="${opts.size || 11}"/>` +
      `<color rgb="FF${opts.color || '000000'}"/>` +
      '<name val="Calibri"/><family val="2"/></font>';
    const fontId = this.indexIn(this.fonts, font);

    const fillId = opts.fill
      ? this.indexIn(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${opts.fill}"/><bgColor indexed="64"/></patternFill></fill>`)
      : 0;

    const edge = (name, on) => (on ? `<${name} style="thin"><color rgb="FF8AA2A8"/></${name}>` : `<${name}/>`);
    const border = `<border><left/><right/>${edge('top', opts.borderTop)}${edge('bottom', opts.borderBottom)}<diagonal/></border>`;
    const borderId = this.indexIn(this.borders, border);

    const numFmtId = this.numFmtId(opts.type);
    const align =
      opts.align || opts.wrap
        ? `<alignment${opts.align ? ` horizontal="${opts.align}"` : ''} vertical="center"${opts.wrap ? ' wrapText="1"' : ''}/>`
        : '';

    const xf =
      `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"` +
      (numFmtId ? ' applyNumberFormat="1"' : '') +
      ' applyFont="1"' +
      (fillId ? ' applyFill="1"' : '') +
      (borderId ? ' applyBorder="1"' : '') +
      (align ? ' applyAlignment="1">' + align + '</xf>' : '/>');

    this.xfs.push(xf);
    const id = this.xfs.length - 1;
    this.cache.set(key, id);
    return id;
  }

  toXml() {
    const formats = this.customFormats.length
      ? `<numFmts count="${this.customFormats.length}">${this.customFormats
          .map((code, i) => `<numFmt numFmtId="${164 + i}" formatCode="${xml(code)}"/>`)
          .join('')}</numFmts>`
      : '';
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      `<styleSheet xmlns="${NS_MAIN}">` +
      formats +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
      `<fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
      `<borders count="${this.borders.length}">${this.borders.join('')}</borders>` +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>'
    );
  }
}

// ---------- one sheet ----------
class Sheet {
  constructor(name) {
    this.name = name;
    this.rows = new Map(); // row number -> Map(column number -> cell xml)
    this.widths = new Map(); // column number -> width
    this.freezeRow = 0;
    this.filter = null; // 'A1:H20'
    this.maxCol = 1;
    this.maxRow = 1;
    this.showGrid = true;
    this.landscape = false;
    this.repeatHeader = false;
  }

  put(row, col, cellXml) {
    if (!this.rows.has(row)) this.rows.set(row, new Map());
    this.rows.get(row).set(col, cellXml);
    this.maxRow = Math.max(this.maxRow, row);
    this.maxCol = Math.max(this.maxCol, col);
  }

  ref(row, col) {
    return `${colLetter(col)}${row}`;
  }

  text(row, col, value, style) {
    const s = clip(String(value));
    this.put(row, col, `<c r="${this.ref(row, col)}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(s)}</t></is></c>`);
  }

  number(row, col, value, style) {
    this.put(row, col, `<c r="${this.ref(row, col)}" s="${style}"><v>${value}</v></c>`);
  }

  formula(row, col, formula, cachedValue, style) {
    this.put(row, col, `<c r="${this.ref(row, col)}" s="${style}"><f>${xml(formula)}</f><v>${cachedValue}</v></c>`);
  }

  blank(row, col, style) {
    this.put(row, col, `<c r="${this.ref(row, col)}" s="${style}"/>`);
  }

  width(col, w) {
    this.widths.set(col, w);
  }

  toXml() {
    const sheetPr = `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`;
    const dimension = `<dimension ref="A1:${this.ref(this.maxRow, this.maxCol)}"/>`;

    const pane = this.freezeRow
      ? `<pane ySplit="${this.freezeRow}" topLeftCell="A${this.freezeRow + 1}" activePane="bottomLeft" state="frozen"/>` +
        `<selection pane="bottomLeft" activeCell="A${this.freezeRow + 1}" sqref="A${this.freezeRow + 1}"/>`
      : '';
    const views = `<sheetViews><sheetView workbookViewId="0"${this.showGrid ? '' : ' showGridLines="0"'}>${pane}</sheetView></sheetViews>`;

    const cols = this.widths.size
      ? '<cols>' +
        [...this.widths.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([c, w]) => `<col min="${c}" max="${c}" width="${w}" customWidth="1"/>`)
          .join('') +
        '</cols>'
      : '';

    const data = [...this.rows.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([r, cells]) => {
        const body = [...cells.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([, c]) => c)
          .join('');
        return `<row r="${r}">${body}</row>`;
      })
      .join('');

    const filter = this.filter ? `<autoFilter ref="${this.filter}"/>` : '';
    const margins = '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>';
    const setup = `<pageSetup paperSize="9" orientation="${this.landscape ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>`;
    const footer = '<headerFooter><oddFooter>&amp;L&amp;A&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter>';

    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
      sheetPr +
      dimension +
      views +
      '<sheetFormatPr defaultRowHeight="15"/>' +
      cols +
      `<sheetData>${data}</sheetData>` +
      filter +
      margins +
      setup +
      footer +
      '</worksheet>'
    );
  }
}

// ---------- the report -> sheets ----------
const HEADER_FILL = '1F4E5A';
const TOTAL_FILL = 'E6EEF0';
const GREY = '666666';

function cellText(col, value) {
  return formatCell(col.type, value);
}

function addNumeric(sheet, row, colNo, type, value, style) {
  if (value === null || value === undefined) return sheet.blank(row, colNo, style);
  sheet.number(row, colNo, value, style);
}

function buildSummarySheet(report, styles, usedNames) {
  const sheet = new Sheet(sheetName('Summary', usedNames));
  sheet.showGrid = false;
  sheet.width(1, 34);
  sheet.width(2, 26);

  let r = 1;
  sheet.text(r++, 1, report.title, styles.get({ bold: true, size: 16, color: HEADER_FILL }));
  if (report.subtitle) sheet.text(r++, 1, report.subtitle, styles.get({ size: 11 }));
  if (report.shop && report.shop.name) {
    sheet.text(r++, 1, [report.shop.name, report.shop.address, report.shop.phone].filter(Boolean).join(' · '), styles.get({ size: 10, color: GREY }));
  }
  const g = report.generatedAt;
  const generated = {
    y: g.getFullYear(), m: g.getMonth() + 1, d: g.getDate(), hh: g.getHours(), mm: g.getMinutes(), ss: g.getSeconds(),
  };
  sheet.text(r++, 1, `Generated ${formatCell('datetime', generated)}`, styles.get({ size: 10, italic: true, color: GREY }));
  r++;

  if (report.summary.length) {
    sheet.text(r, 1, 'Key figures', styles.get({ bold: true, color: 'FFFFFF', fill: HEADER_FILL }));
    sheet.blank(r, 2, styles.get({ fill: HEADER_FILL }));
    r++;
    for (const s of report.summary) {
      sheet.text(r, 1, s.label, styles.get({ borderBottom: true }));
      const style = styles.get({ type: s.type, align: 'right', borderBottom: true, bold: true });
      if (isNumericType(s.type)) addNumeric(sheet, r, 2, s.type, s.value, style);
      else if (isDateType(s.type)) {
        if (s.value) sheet.number(r, 2, excelSerial(s.value), style);
        else sheet.blank(r, 2, style);
      } else if (s.value === null) sheet.blank(r, 2, style);
      else sheet.text(r, 2, s.value, style);
      r++;
    }
    r++;
  }

  for (const note of report.notes) {
    sheet.text(r++, 1, note, styles.get({ size: 10, italic: true, color: GREY }));
  }
  return sheet;
}

function buildTableSheet(table, styles, usedNames) {
  const sheet = new Sheet(sheetName(table.name, usedNames));
  const { columns, rows } = table;
  sheet.freezeRow = 1;
  sheet.repeatHeader = true;
  sheet.landscape = columns.length > 6;

  // header row
  columns.forEach((c, i) => {
    const align = isNumericType(c.type) || isDateType(c.type) ? 'right' : 'left';
    sheet.text(1, i + 1, c.header, styles.get({ bold: true, color: 'FFFFFF', fill: HEADER_FILL, align }));
  });

  // data rows
  rows.forEach((row, ri) => {
    const r = ri + 2;
    columns.forEach((c, ci) => {
      const v = row[c.key];
      const col = ci + 1;
      const style = styles.get({ type: c.type });
      if (v === null || v === undefined) return; // empty cell
      if (isNumericType(c.type)) sheet.number(r, col, v, style);
      else if (isDateType(c.type)) sheet.number(r, col, excelSerial(v), style);
      else sheet.text(r, col, v, style);
    });
  });

  let last = rows.length + 1;

  if (rows.length) {
    sheet.filter = `A1:${colLetter(columns.length)}${last}`;
  } else {
    sheet.text(2, 1, 'No data for this period', styles.get({ italic: true, color: GREY }));
    last = 2;
  }

  // totals: real SUM formulas, one blank row below the data so the filter never swallows them
  if (table.totals && rows.length) {
    const r = last + 2;
    const label = styles.get({ bold: true, fill: TOTAL_FILL, borderTop: true });
    columns.forEach((c, ci) => {
      const col = ci + 1;
      const total = table.totals.sum[c.key];
      const style = styles.get({ type: c.type, bold: true, fill: TOTAL_FILL, borderTop: true });
      if (ci === 0) sheet.text(r, col, table.totals.label, label);
      else if (total !== undefined) {
        const L = colLetter(col);
        sheet.formula(r, col, `SUM(${L}2:${L}${rows.length + 1})`, total, style);
      } else sheet.blank(r, col, label);
    });
    last = r;
  }

  if (table.note) sheet.text(last + 2, 1, table.note, styles.get({ size: 10, italic: true, color: GREY }));

  // column widths from what is actually in each column
  columns.forEach((c, ci) => {
    let w;
    if (c.width) w = c.width;
    else {
      w = c.header.length + 3; // room for the filter button
      for (const row of rows) {
        const v = row[c.key];
        if (v === null || v === undefined) continue;
        w = Math.max(w, cellText(c, v).length + 2);
      }
      if (table.totals && table.totals.sum[c.key] !== undefined) {
        w = Math.max(w, cellText(c, table.totals.sum[c.key]).length + 2);
      }
      w = Math.min(Math.max(w, 10), 55);
    }
    sheet.width(ci + 1, w);
  });

  return sheet;
}

// ---------- the zip ----------
function workbookXml(sheets) {
  const names = sheets
    .map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join('');

  const defined = [];
  sheets.forEach((s, i) => {
    const quoted = `'${s.name.replace(/'/g, "''")}'`;
    if (s.repeatHeader) defined.push(`<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${xml(quoted)}!$1:$1</definedName>`);
    if (s.filter) {
      const [a, b] = s.filter.split(':');
      const abs = (ref) => ref.replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2');
      defined.push(`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xml(quoted)}!${abs(a)}:${abs(b)}</definedName>`);
    }
  });

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    '<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews>' +
    `<sheets>${names}</sheets>` +
    (defined.length ? `<definedNames>${defined.join('')}</definedNames>` : '') +
    '<calcPr calcId="191029" fullCalcOnLoad="1"/>' +
    '</workbook>'
  );
}

async function buildWorkbook(description) {
  const report = normalizeReport(description);
  const styles = new Styles();
  const usedNames = new Set();

  const sheets = [buildSummarySheet(report, styles, usedNames)];
  for (const t of report.tables) sheets.push(buildTableSheet(t, styles, usedNames));

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      sheets
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('') +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      '</Types>'
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
      '</Relationships>'
  );
  zip.file('xl/workbook.xml', workbookXml(sheets));
  zip.file(
    'xl/_rels/workbook.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('') +
      `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      '</Relationships>'
  );
  sheets.forEach((s, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, s.toXml()));
  zip.file('xl/styles.xml', styles.toXml());

  const created = report.generatedAt.toISOString().replace(/\.\d+Z$/, 'Z');
  zip.file(
    'docProps/core.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      `<dc:title>${xml(report.title)}</dc:title><dc:creator>Pharmacy POS</dc:creator>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${created}</dcterms:created>` +
      '</cp:coreProperties>'
  );
  zip.file(
    'docProps/app.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Pharmacy POS</Application></Properties>'
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

module.exports = { buildWorkbook, colLetter, sheetName };
