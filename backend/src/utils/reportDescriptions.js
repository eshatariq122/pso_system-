// ---------------------------------------------------------------------------
// WHAT EACH DOWNLOADABLE REPORT LOOKS LIKE
// For every report: fetch the numbers (utils/reportData.js - the same functions the screens use),
// then describe them in the shape the file makers read (utils/reportSpec.js).
//
// To make another report downloadable, add one entry to EXPORTABLE at the bottom.
// ---------------------------------------------------------------------------
const shop = require('./shop');
const { formatCell, toParts } = require('./reportSpec');
const { getPerformanceReport, getInventoryValuationReport } = require('./reportData');

const prettyDate = (ymd) => formatCell('date', toParts(ymd, 'date'));
const capitalize = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

// ---------- employee performance ----------
function describePerformance(report, now) {
  const rows = report.data;
  const top = rows.length && Number(rows[0].sales_count) > 0 ? rows[0] : null;

  return {
    title: 'Employee Performance',
    subtitle: `${prettyDate(report.from)} to ${prettyDate(report.to)}`,
    generatedAt: now,
    shop,
    summary: [
      { label: 'Net sales', value: report.totals.net, type: 'money' },
      { label: 'Sales made', value: report.totals.sales_count, type: 'int' },
      { label: 'Items sold', value: report.totals.items_sold, type: 'int' },
      { label: 'Top seller', value: top ? top.full_name : '—', type: 'text' },
    ],
    chart: {
      title: 'Net sales by employee (after refunds)',
      type: 'money',
      items: rows.map((r) => ({
        label: r.full_name,
        value: r.net,
        note: `${r.sales_count} ${r.sales_count === 1 ? 'sale' : 'sales'}`,
      })),
    },
    tables: [
      {
        name: 'Staff performance',
        title: 'Details',
        columns: [
          { key: 'full_name', header: 'Employee', type: 'text' },
          { key: 'role', header: 'Role', type: 'text' },
          { key: 'sales_count', header: 'Sales', type: 'int' },
          { key: 'gross', header: 'Gross sales', type: 'money' },
          { key: 'refunded', header: 'Refunds', type: 'money' },
          { key: 'net', header: 'Net sales', type: 'money' },
          { key: 'average_sale', header: 'Average sale', type: 'money' },
          { key: 'items_sold', header: 'Items sold', type: 'int' },
          { key: 'discounts', header: 'Discounts given', type: 'money' },
          { key: 'hours', header: 'Hours worked', type: 'hours' },
          { key: 'sales_per_hour', header: 'Net per hour', type: 'money' },
        ],
        rows: rows.map((r) => ({ ...r, role: capitalize(r.role) })),
        totals: { label: 'Total', sum: ['sales_count', 'gross', 'refunded', 'net', 'items_sold', 'discounts', 'hours'] },
      },
    ],
    notes: [
      'Net sales = gross sales minus refunds. Sales made before logins were introduced have no employee and are not counted.',
      'Net per hour appears once someone has worked at least 6 minutes in the period.',
    ],
  };
}

// ---------- inventory valuation ----------
function describeInventoryValuation(report, now) {
  const all = report.by_category;
  const top = all.slice(0, 10);
  const rest = all.slice(10);
  const chartItems = top.map((c) => ({ label: c.name, value: c.retail_value, note: `${Number(c.units).toLocaleString('en-US')} units` }));
  if (rest.length) {
    const units = rest.reduce((n, c) => n + Number(c.units), 0);
    const value = rest.reduce((n, c) => n + Math.round(Number(c.retail_value) * 100), 0) / 100;
    chartItems.push({ label: `All other (${rest.length} categories)`, value, note: `${units.toLocaleString('en-US')} units` });
  }

  return {
    title: 'Inventory Valuation',
    subtitle: `Stock on hand as of ${prettyDate(new Date(now.getTime()).toLocaleDateString('en-CA'))}`,
    generatedAt: now,
    shop,
    summary: [
      { label: 'Value at cost price', value: report.cost_value, type: 'money' },
      { label: 'Value at selling price', value: report.retail_value, type: 'money' },
      { label: 'Potential profit', value: report.potential_profit, type: 'money' },
      { label: 'Margin', value: report.margin_percent, type: 'percent' },
      { label: 'Units in stock', value: report.total_units, type: 'int' },
      { label: 'Products in stock', value: report.products_in_stock, type: 'int' },
      { label: 'Missing cost price', value: report.missing_cost, type: 'int' },
    ],
    chart: { title: 'Stock value by category (selling price)', type: 'money', items: chartItems },
    tables: [
      {
        name: 'Categories',
        title: 'Stock value by category',
        columns: [
          { key: 'name', header: 'Category', type: 'text' },
          { key: 'products', header: 'Products', type: 'int' },
          { key: 'units', header: 'Units', type: 'int' },
          { key: 'cost_value', header: 'Value at cost', type: 'money' },
          { key: 'retail_value', header: 'Value at selling price', type: 'money' },
        ],
        rows: all,
        totals: { label: 'Total', sum: ['products', 'units', 'cost_value', 'retail_value'] },
        note:
          report.missing_cost > 0
            ? `${report.missing_cost} products have no cost price, so the cost value and profit only count products that have one.`
            : '',
      },
    ],
    notes: [],
  };
}

// ---------- the list the download route uses ----------
const EXPORTABLE = {
  performance: {
    label: 'Employee performance',
    async build(db, query, now) {
      const report = await getPerformanceReport(db, query, now);
      return { description: describePerformance(report, now), fileBase: `performance_${report.from}_to_${report.to}` };
    },
  },
  'inventory-valuation': {
    label: 'Inventory valuation',
    async build(db, query, now) {
      const report = await getInventoryValuationReport(db, 2000); // every category; the file groups the chart itself
      return {
        description: describeInventoryValuation(report, now),
        fileBase: `inventory-valuation_${now.toLocaleDateString('en-CA')}`,
      };
    },
  },
};

module.exports = { EXPORTABLE, describePerformance, describeInventoryValuation };
