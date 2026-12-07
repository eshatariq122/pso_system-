// ---------------------------------------------------------------------------
// PDF MAKER
// Turns a report description (see reportSpec.js) into a printable PDF:
//   shop header, title, key-figure boxes, a bar graph, tables (header repeats on every page),
//   and "Page 1 of 3" at the bottom of every page.
//
// Uses only `pdf-lib`. The built-in PDF fonts are used, so no font files are needed.
// (They cover English and Western European letters. Anything else prints as "?" instead of failing.
//  The Excel file keeps the original text.)
// ---------------------------------------------------------------------------
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const { normalizeReport, formatCell, isNumericType, isDateType } = require('./reportSpec');

const A4 = { w: 595.28, h: 841.89 };
const MARGIN = 36;
const FOOTER_SPACE = 34; // keep this much room at the bottom for the footer

const hex = (h) => rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);
const C = {
  brand: hex('1F4E5A'),
  brandLight: hex('E6EEF0'),
  zebra: hex('F5F8F9'),
  card: hex('F2F6F7'),
  line: hex('C9D6D9'),
  text: hex('1B2B30'),
  grey: hex('667C83'),
  white: hex('FFFFFF'),
  bar: hex('2C7A8C'),
  barNegative: hex('B3382C'),
};

const MAX_CHART_ITEMS = 15;

function buildMeasurer(font) {
  const supported = new Set(font.getCharacterSet());
  // text the font can print: unknown characters become "?", line breaks become spaces
  const safe = (text) => {
    let out = '';
    for (const ch of String(text).replace(/[\r\n\t]+/g, ' ')) {
      out += supported.has(ch.codePointAt(0)) ? ch : '?';
    }
    return out;
  };
  return { safe, width: (text, size) => font.widthOfTextAtSize(safe(text), size) };
}

async function buildPdf(description) {
  const report = normalizeReport(description);
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const M = { regular: buildMeasurer(regular), bold: buildMeasurer(bold), italic: buildMeasurer(italic) };
  const FONTS = { regular, bold, italic };

  // wide tables get a landscape page
  const landscape = report.tables.some((t) => t.columns.length > 6);
  const PAGE = landscape ? { w: A4.h, h: A4.w } : A4;
  const contentW = PAGE.w - MARGIN * 2;

  // ---------- drawing helpers ----------
  const pages = [];
  let page = null;
  let y = 0;

  const text = (str, x, yy, { size = 9, font = 'regular', color = C.text, align = 'left', maxWidth } = {}) => {
    let s = M[font].safe(str);
    if (maxWidth !== undefined) s = fit(s, size, font, maxWidth);
    const w = M[font].width(s, size);
    const px = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    if (s) page.drawText(s, { x: px, y: yy, size, font: FONTS[font], color });
    return w;
  };

  const fit = (s, size, font, maxWidth) => {
    if (M[font].width(s, size) <= maxWidth) return s;
    let t = s;
    while (t.length > 1 && M[font].width(`${t}…`, size) > maxWidth) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  };

  const rect = (x, yy, w, h, color) => page.drawRectangle({ x, y: yy, width: w, height: h, color });
  const hline = (x1, x2, yy, color = C.line, thickness = 0.6) =>
    page.drawLine({ start: { x: x1, y: yy }, end: { x: x2, y: yy }, thickness, color });

  const wrap = (str, size, font, maxWidth) => {
    const words = M[font].safe(str).split(' ');
    const lines = [];
    let line = '';
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (M[font].width(next, size) <= maxWidth || !line) line = next;
      else {
        lines.push(line);
        line = w;
      }
    }
    if (line) lines.push(line);
    return lines;
  };

  const newPage = () => {
    page = pdf.addPage([PAGE.w, PAGE.h]);
    pages.push(page);
    if (pages.length === 1) return;
    // running header on pages 2, 3, ...
    y = PAGE.h - MARGIN;
    text(report.title, MARGIN, y - 8, { size: 9, font: 'bold', color: C.brand });
    if (report.shop && report.shop.name) text(report.shop.name, PAGE.w - MARGIN, y - 8, { size: 9, color: C.grey, align: 'right' });
    hline(MARGIN, PAGE.w - MARGIN, y - 14);
    y -= 28;
  };

  const ensure = (height) => {
    if (y - height < MARGIN + FOOTER_SPACE) newPage();
  };

  // ---------- page 1 header ----------
  newPage();
  const bandH = 54;
  rect(0, PAGE.h - bandH, PAGE.w, bandH, C.brand);
  const shop = report.shop || {};
  text(shop.name || 'Pharmacy POS', MARGIN, PAGE.h - 25, { size: 15, font: 'bold', color: C.white });
  const contact = [shop.address, shop.phone].filter(Boolean).join('  ·  ');
  if (contact) text(contact, MARGIN, PAGE.h - 41, { size: 8.5, color: hex('CFE3E8') });
  text('REPORT', PAGE.w - MARGIN, PAGE.h - 25, { size: 9, font: 'bold', color: hex('CFE3E8'), align: 'right' });

  y = PAGE.h - bandH - 30;
  text(report.title, MARGIN, y, { size: 21, font: 'bold', color: C.brand, maxWidth: contentW });
  y -= 18;
  if (report.subtitle) {
    text(report.subtitle, MARGIN, y, { size: 11, color: C.text, maxWidth: contentW });
    y -= 15;
  }
  const g = report.generatedAt;
  const stamp = formatCell('datetime', {
    y: g.getFullYear(), m: g.getMonth() + 1, d: g.getDate(), hh: g.getHours(), mm: g.getMinutes(), ss: g.getSeconds(),
  });
  text(`Generated ${stamp}`, MARGIN, y, { size: 8.5, font: 'italic', color: C.grey });
  y -= 22;

  // ---------- key figures ----------
  if (report.summary.length) {
    const perRow = Math.min(report.summary.length, landscape ? 5 : 4);
    const gap = 8;
    const cardW = (contentW - gap * (perRow - 1)) / perRow;
    const cardH = 48;
    for (let i = 0; i < report.summary.length; i += perRow) {
      ensure(cardH + gap);
      report.summary.slice(i, i + perRow).forEach((s, k) => {
        const x = MARGIN + k * (cardW + gap);
        rect(x, y - cardH, cardW, cardH, C.card);
        rect(x, y - cardH, 3, cardH, C.brand);
        text(s.label.toUpperCase(), x + 11, y - 15, { size: 7.5, font: 'bold', color: C.grey, maxWidth: cardW - 18 });
        let shown = s.value === null ? '—' : formatCell(s.type, s.value);
        let size = 15;
        while (size > 8 && M.bold.width(shown, size) > cardW - 20) size -= 0.5;
        text(shown, x + 11, y - 36, { size, font: 'bold', color: C.text, maxWidth: cardW - 18 });
      });
      y -= cardH + gap;
    }
    y -= 10;
  }

  // ---------- bar graph ----------
  if (report.chart) {
    const items = report.chart.items.slice(0, MAX_CHART_ITEMS);
    const rowH = 17;
    ensure(26 + items.length * rowH + 10);
    text(report.chart.title || 'Chart', MARGIN, y, { size: 12, font: 'bold', color: C.brand });
    y -= 10;

    const labelW = Math.min(150, contentW * 0.27);
    const valueW = Math.min(170, contentW * 0.3);
    const x0 = MARGIN + labelW + 8;
    const x1 = PAGE.w - MARGIN - valueW - 8;
    const barsW = x1 - x0;

    const values = items.map((it) => it.value);
    const lo = Math.min(0, ...values);
    const hi = Math.max(0, ...values);
    const span = hi - lo || 1;
    const zeroX = x0 + ((0 - lo) / span) * barsW;

    items.forEach((it, i) => {
      const top = y - i * rowH;
      const mid = top - rowH / 2 - 3;
      text(it.label, MARGIN, mid, { size: 8.5, maxWidth: labelW });
      const vx = x0 + ((it.value - lo) / span) * barsW;
      const left = Math.min(zeroX, vx);
      const width = Math.abs(vx - zeroX);
      rect(x0, top - rowH + 4, barsW, rowH - 7, C.zebra); // the track behind the bar
      if (width > 0.4) rect(left, top - rowH + 4, width, rowH - 7, it.value < 0 ? C.barNegative : C.bar);
      const valueText = formatCell(report.chart.type, it.value) + (it.note ? `  ·  ${it.note}` : '');
      text(valueText, PAGE.w - MARGIN, mid, { size: 8.5, font: 'bold', align: 'right', maxWidth: valueW });
    });
    if (lo < 0) page.drawLine({ start: { x: zeroX, y: y }, end: { x: zeroX, y: y - items.length * rowH }, thickness: 0.6, color: C.grey });
    y -= items.length * rowH + 4;
    if (report.chart.items.length > MAX_CHART_ITEMS) {
      text(`Showing the top ${MAX_CHART_ITEMS} of ${report.chart.items.length}. The tables below list everything.`, MARGIN, y - 8, {
        size: 8, font: 'italic', color: C.grey,
      });
      y -= 12;
    }
    y -= 16;
  }

  // ---------- tables ----------
  const FS = 8.5; // table text size
  const PAD = 5;
  const ROW_H = 16;

  const cellString = (col, value) => (value === null || value === undefined ? (isNumericType(col.type) || isDateType(col.type) ? '—' : '') : formatCell(col.type, value));

  function columnWidths(table) {
    const natural = table.columns.map((c) => {
      let w = M.bold.width(c.header, FS);
      for (const row of table.rows) w = Math.max(w, M.regular.width(cellString(c, row[c.key]).slice(0, 70), FS));
      if (table.totals && table.totals.sum[c.key] !== undefined) w = Math.max(w, M.bold.width(formatCell(c.type, table.totals.sum[c.key]), FS));
      return Math.min(w, c.type === 'text' ? 230 : w) + PAD * 2;
    });
    const total = natural.reduce((a, b) => a + b, 0);

    if (total <= contentW) {
      // spread the spare room, favouring text columns
      const extra = contentW - total;
      const textCols = table.columns.filter((c) => c.type === 'text').length;
      return natural.map((w, i) => {
        if (textCols) return table.columns[i].type === 'text' ? w + extra / textCols : w;
        return w + extra / natural.length;
      });
    }

    // too wide: text columns give up room first (but not below a readable minimum)
    const MIN_TEXT = 70;
    let need = total - contentW;
    const give = natural.map((w, i) => (table.columns[i].type === 'text' ? Math.max(0, w - MIN_TEXT) : 0));
    const giveTotal = give.reduce((a, b) => a + b, 0);
    if (giveTotal >= need) return natural.map((w, i) => w - (giveTotal ? (give[i] / giveTotal) * need : 0));
    need -= giveTotal;
    const afterText = natural.map((w, i) => w - give[i]);
    const scale = contentW / afterText.reduce((a, b) => a + b, 0);
    return afterText.map((w) => w * scale);
  }

  function drawHeaderRow(table, widths) {
    rect(MARGIN, y - ROW_H, contentW, ROW_H, C.brand);
    let x = MARGIN;
    table.columns.forEach((c, i) => {
      const right = isNumericType(c.type) || isDateType(c.type);
      text(c.header, right ? x + widths[i] - PAD : x + PAD, y - 11, {
        size: FS, font: 'bold', color: C.white, align: right ? 'right' : 'left', maxWidth: widths[i] - PAD * 2,
      });
      x += widths[i];
    });
    y -= ROW_H;
  }

  for (const table of report.tables) {
    const widths = columnWidths(table);

    // keep the heading, the column titles and a couple of rows together
    ensure((table.title ? 22 : 0) + ROW_H * (2 + Math.min(table.rows.length, 2)) + 6);
    if (table.title) {
      text(table.title, MARGIN, y - 2, { size: 12, font: 'bold', color: C.brand });
      y -= 14;
    }
    drawHeaderRow(table, widths);

    if (table.rows.length === 0) {
      text('No data for this period', MARGIN + PAD, y - 11, { size: FS, font: 'italic', color: C.grey });
      y -= ROW_H;
    }

    table.rows.forEach((row, ri) => {
      if (y - ROW_H < MARGIN + FOOTER_SPACE) {
        newPage();
        drawHeaderRow(table, widths);
      }
      if (ri % 2 === 1) rect(MARGIN, y - ROW_H, contentW, ROW_H, C.zebra);
      let x = MARGIN;
      table.columns.forEach((c, i) => {
        const right = isNumericType(c.type) || isDateType(c.type);
        const s = cellString(c, row[c.key]);
        text(s, right ? x + widths[i] - PAD : x + PAD, y - 11, { size: FS, align: right ? 'right' : 'left', maxWidth: widths[i] - PAD * 2 });
        x += widths[i];
      });
      y -= ROW_H;
    });

    if (table.totals && table.rows.length) {
      if (y - ROW_H < MARGIN + FOOTER_SPACE) {
        newPage();
        drawHeaderRow(table, widths);
      }
      rect(MARGIN, y - ROW_H, contentW, ROW_H, C.brandLight);
      hline(MARGIN, MARGIN + contentW, y, C.brand, 0.9);
      let x = MARGIN;
      table.columns.forEach((c, i) => {
        const total = table.totals.sum[c.key];
        if (i === 0) text(table.totals.label, x + PAD, y - 11, { size: FS, font: 'bold', maxWidth: widths[i] - PAD * 2 });
        else if (total !== undefined) {
          text(formatCell(c.type, total), x + widths[i] - PAD, y - 11, { size: FS, font: 'bold', align: 'right', maxWidth: widths[i] - PAD * 2 });
        }
        x += widths[i];
      });
      y -= ROW_H;
    } else if (table.rows.length) {
      hline(MARGIN, MARGIN + contentW, y);
    }

    if (table.note) {
      y -= 6;
      for (const line of wrap(table.note, 8, 'italic', contentW)) {
        ensure(11);
        text(line, MARGIN, y - 8, { size: 8, font: 'italic', color: C.grey });
        y -= 11;
      }
    }
    y -= 20;
  }

  // ---------- closing notes ----------
  for (const note of report.notes) {
    for (const line of wrap(note, 8, 'italic', contentW)) {
      ensure(11);
      text(line, MARGIN, y - 8, { size: 8, font: 'italic', color: C.grey });
      y -= 11;
    }
  }

  // ---------- footer on every page (done last, so we know how many pages there are) ----------
  pages.forEach((p, i) => {
    page = p;
    hline(MARGIN, PAGE.w - MARGIN, MARGIN + 14);
    text([shop.name, `Generated ${stamp}`].filter(Boolean).join('  ·  '), MARGIN, MARGIN + 3, { size: 8, color: C.grey, maxWidth: contentW - 90 });
    text(`Page ${i + 1} of ${pages.length}`, PAGE.w - MARGIN, MARGIN + 3, { size: 8, font: 'bold', color: C.grey, align: 'right' });
  });

  pdf.setTitle(M.regular.safe(report.title));
  pdf.setAuthor('Pharmacy POS');
  pdf.setCreator('Pharmacy POS');
  pdf.setProducer('Pharmacy POS');
  pdf.setCreationDate(report.generatedAt);
  pdf.setModificationDate(report.generatedAt);

  return Buffer.from(await pdf.save());
}

module.exports = { buildPdf };
