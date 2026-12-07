// ---------------------------------------------------------------------------
// THE REPORT DESCRIPTION
// Every report downloads through one plain object. The Excel maker and the PDF maker
// both read it, so a new report never needs new file code - it only needs a description.
//
//   {
//     title:       'Employee Performance',
//     subtitle:    '01 Nov 2026 to 30 Nov 2026',          (optional)
//     generatedAt: new Date(),
//     shop:        { name, address, phone },               (optional, printed on the PDF)
//     summary:     [{ label: 'Net sales', value: 1234.5, type: 'money' }],     key figures
//     chart:       { title, type: 'money', items: [{ label, value }] },        (optional bar graph)
//     tables: [{
//       name:    'Staff',                                  Excel sheet name
//       title:   'Details',                                heading above the table in the PDF
//       columns: [{ key, header, type, width? }],          type: text | int | number | money |
//                                                                percent | hours | date | datetime
//       rows:    [{ ...one value per column key }],        numbers stay numbers, dates stay dates
//       totals:  { label: 'Total', sum: ['net', 'sales_count'] },   (optional totals row)
//       note:    'small print under the table',            (optional)
//     }],
//     notes: ['small print at the end'],                   (optional)
//   }
// ---------------------------------------------------------------------------

const TYPES = ['text', 'int', 'number', 'money', 'percent', 'hours', 'date', 'datetime'];
const NUMERIC = new Set(['int', 'number', 'money', 'percent', 'hours']);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const isNumericType = (type) => NUMERIC.has(type);
const isDateType = (type) => type === 'date' || type === 'datetime';

class ReportSpecError extends Error {}

// Turn a database value into a real number. Blank means "no value" (null); anything else that is not a number is a bug.
function toNumber(value, where) {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isFinite(n)) throw new ReportSpecError(`${where} is not a number: ${JSON.stringify(value)}`);
  return n;
}

// 'YYYY-MM-DD', 'YYYY-MM-DDTHH:MM...' or a Date -> { y, m, d, hh, mm, ss } (the wall-clock time on the server)
function toParts(value, where) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new ReportSpecError(`${where} is an invalid date`);
    return {
      y: value.getFullYear(),
      m: value.getMonth() + 1,
      d: value.getDate(),
      hh: value.getHours(),
      mm: value.getMinutes(),
      ss: value.getSeconds(),
    };
  }
  const text = String(value).trim();
  const plain = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (plain) return checkParts({ y: +plain[1], m: +plain[2], d: +plain[3], hh: 0, mm: 0, ss: 0 }, value, where);
  const stamp = new Date(text);
  if (/^\d{4}-\d{2}-\d{2}[T ]/.test(text) && !Number.isNaN(stamp.getTime())) return toParts(stamp, where);
  throw new ReportSpecError(`${where} is not a date: ${JSON.stringify(value)}`);
}

function checkParts(p, original, where) {
  const test = new Date(Date.UTC(p.y, p.m - 1, p.d));
  if (test.getUTCFullYear() !== p.y || test.getUTCMonth() !== p.m - 1 || test.getUTCDate() !== p.d) {
    throw new ReportSpecError(`${where} is not a real date: ${JSON.stringify(original)}`);
  }
  return p;
}

// Excel stores a date as the number of days since 1899-12-30 (the time of day is the fraction)
function excelSerial(parts) {
  const days = Date.UTC(parts.y, parts.m - 1, parts.d) / 86400000 + 25569;
  const fraction = (parts.hh * 3600 + parts.mm * 60 + parts.ss) / 86400;
  return days + fraction;
}

const pad = (n) => String(n).padStart(2, '0');

// ---------------------------------------------------------------------------
// text shown on the PDF (the Excel file keeps the real numbers and formats them itself)
// ---------------------------------------------------------------------------
function groupDigits(intText) {
  return intText.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function fixed(n, decimals) {
  const negative = n < 0 && Number(Math.abs(n).toFixed(decimals)) !== 0;
  const [whole, frac] = Math.abs(n).toFixed(decimals).split('.');
  return `${negative ? '-' : ''}${groupDigits(whole)}${frac ? `.${frac}` : ''}`;
}

function formatHours(h) {
  const total = Math.round(h * 60);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return hh > 0 ? `${hh}h ${mm}m` : `${mm}m`;
}

function formatCell(type, value) {
  if (value === null || value === undefined) return '';
  switch (type) {
    case 'int':
      return fixed(value, 0);
    case 'number':
      return fixed(value, 2);
    case 'money': {
      const text = fixed(Math.abs(value), 2);
      return Number(value.toFixed(2)) < 0 ? `-Rs ${text}` : `Rs ${text}`;
    }
    case 'percent':
      return `${Number(value.toFixed(1))}%`;
    case 'hours':
      return formatHours(value);
    case 'date': {
      const p = value;
      return `${pad(p.d)} ${MONTHS[p.m - 1]} ${p.y}`;
    }
    case 'datetime': {
      const p = value;
      return `${pad(p.d)} ${MONTHS[p.m - 1]} ${p.y} ${pad(p.hh)}:${pad(p.mm)}`;
    }
    default:
      return String(value);
  }
}

// ---------------------------------------------------------------------------
// totals: money is added up in whole hundredths so 0.1 + 0.2 comes out as 0.3
// ---------------------------------------------------------------------------
function sumColumn(rows, key, type) {
  if (type === 'int') return rows.reduce((n, r) => n + (r[key] ?? 0), 0);
  const hundredths = rows.reduce((n, r) => n + Math.round((r[key] ?? 0) * 100), 0);
  return hundredths / 100;
}

// ---------------------------------------------------------------------------
// Check a report description and clean it up. Both file makers call this first, so they
// always see exactly the same thing: real numbers, real dates, every column present.
// ---------------------------------------------------------------------------
function normalizeReport(input) {
  if (!input || typeof input !== 'object') throw new ReportSpecError('A report description is required');
  if (!input.title) throw new ReportSpecError('A report needs a title');

  const generatedAt = input.generatedAt instanceof Date ? input.generatedAt : new Date();

  const summary = (input.summary || []).map((s, i) => {
    const type = s.type || 'text';
    if (!TYPES.includes(type)) throw new ReportSpecError(`summary[${i}] has an unknown type "${type}"`);
    const where = `summary "${s.label}"`;
    let value = s.value;
    if (isNumericType(type)) value = toNumber(value, where);
    else if (isDateType(type)) value = toParts(value, where);
    else value = value === null || value === undefined ? null : String(value);
    return { label: String(s.label), type, value };
  });

  let chart = null;
  if (input.chart && input.chart.items && input.chart.items.length) {
    const type = input.chart.type || 'money';
    if (!isNumericType(type)) throw new ReportSpecError('The chart type must be numeric');
    chart = {
      title: input.chart.title || '',
      type,
      items: input.chart.items.map((it, i) => ({
        label: String(it.label),
        value: toNumber(it.value, `chart item ${i + 1} "${it.label}"`) ?? 0,
        note: it.note ? String(it.note) : '',
      })),
    };
  }

  const usedNames = new Set();
  const tables = (input.tables || []).map((t, ti) => {
    if (!t.columns || !t.columns.length) throw new ReportSpecError(`Table ${ti + 1} has no columns`);
    const columns = t.columns.map((c) => {
      const type = c.type || 'text';
      if (!TYPES.includes(type)) throw new ReportSpecError(`Column "${c.key}" has an unknown type "${type}"`);
      return { key: c.key, header: String(c.header ?? c.key), type, width: c.width || null };
    });

    const rows = (t.rows || []).map((row, ri) => {
      const out = {};
      for (const c of columns) {
        const where = `Table "${t.name || ti + 1}", row ${ri + 1}, column "${c.key}"`;
        const raw = row[c.key];
        if (isNumericType(c.type)) out[c.key] = toNumber(raw, where);
        else if (isDateType(c.type)) out[c.key] = toParts(raw, where);
        else out[c.key] = raw === null || raw === undefined ? null : String(raw);
      }
      return out;
    });

    let totals = null;
    if (t.totals && t.totals.sum && t.totals.sum.length) {
      const sum = {};
      for (const key of t.totals.sum) {
        const col = columns.find((c) => c.key === key);
        if (!col || !isNumericType(col.type) || col.type === 'percent') {
          throw new ReportSpecError(`Cannot total column "${key}" (it must be a number column)`);
        }
        if (col === columns[0]) {
          throw new ReportSpecError(`Cannot total the first column "${key}" (it holds the "Total" label)`);
        }
        sum[key] = sumColumn(rows, key, col.type);
      }
      totals = { label: t.totals.label || 'Total', sum };
    }

    return {
      name: String(t.name || `Table ${ti + 1}`),
      title: t.title || '',
      columns,
      rows,
      totals,
      note: t.note || '',
    };
  });

  // names of the sheets must be unique; make sure nothing is blank
  for (const t of tables) {
    let base = t.name;
    let n = 2;
    while (usedNames.has(base.toLowerCase())) base = `${t.name} ${n++}`;
    usedNames.add(base.toLowerCase());
    t.name = base;
  }

  return {
    title: String(input.title),
    subtitle: input.subtitle ? String(input.subtitle) : '',
    generatedAt,
    shop: input.shop || null,
    summary,
    chart,
    tables,
    notes: (input.notes || []).map(String),
  };
}

module.exports = {
  TYPES,
  MONTHS,
  ReportSpecError,
  isNumericType,
  isDateType,
  toNumber,
  toParts,
  excelSerial,
  formatCell,
  formatHours,
  sumColumn,
  normalizeReport,
};
