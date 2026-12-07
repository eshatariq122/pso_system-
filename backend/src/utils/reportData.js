// ---------------------------------------------------------------------------
// REPORT NUMBERS (one place)
// Every report's calculations live here. The screens (routes/reports.js,
// routes/inventory.js) and the Excel/PDF downloads (routes/exports.js) all call
// these same functions, so a number can never differ between the screen and a file.
//
// Each report has two parts:
//   - get...Report(db, ...)  runs the database queries
//   - build...(...)          does the arithmetic on plain rows (easy to test with no database)
// ---------------------------------------------------------------------------

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const dayString = (d) => d.toLocaleDateString('en-CA'); // YYYY-MM-DD

// the start of a day, and the start of the next day (in the server's own time zone)
const dayStart = (str) => new Date(`${str}T00:00:00`);
const nextDay = (str) => {
  const d = dayStart(str);
  d.setDate(d.getDate() + 1);
  return d;
};

// ?from= and ?to= (YYYY-MM-DD). Missing or invalid values fall back to the last 30 days.
function resolveRange(query = {}, now = new Date()) {
  const monthAgo = new Date(now.getTime() - 29 * 86400000);
  const from = isDate(query.from) ? query.from : dayString(monthAgo);
  const to = isDate(query.to) ? query.to : dayString(now);
  return { from, to };
}

// ---------------------------------------------------------------------------
// Employee performance
// ---------------------------------------------------------------------------

// staff:      rows from the sales-per-employee query
// attendance: rows with user_id, clock_in, clock_out
function buildPerformance({ staff, attendance, from, to, now = new Date() }) {
  const hoursBy = new Map();
  for (const a of attendance) {
    const end = a.clock_out ? new Date(a.clock_out) : now;
    const h = Math.max(0, (end - new Date(a.clock_in)) / 3600000);
    hoursBy.set(a.user_id, (hoursBy.get(a.user_id) || 0) + h);
  }

  const rows = staff
    .filter((r) => r.sales_count > 0 || r.is_active)
    .map((r) => {
      const gross = Number(r.gross);
      const refunded = Number(r.refunded);
      const net = gross - refunded;
      const h = hoursBy.get(r.id) || 0;
      return {
        id: r.id,
        full_name: r.full_name,
        role: r.role,
        sales_count: r.sales_count,
        gross: gross.toFixed(2),
        refunded: refunded.toFixed(2),
        net: net.toFixed(2),
        discounts: Number(r.discounts).toFixed(2),
        items_sold: r.items_sold,
        average_sale: r.sales_count > 0 ? (gross / r.sales_count).toFixed(2) : '0.00',
        hours: Number(h.toFixed(2)),
        sales_per_hour: h >= 0.1 ? (net / h).toFixed(2) : null, // needs at least 6 minutes of work to mean anything
      };
    });

  const totals = rows.reduce(
    (t, r) => ({
      sales_count: t.sales_count + r.sales_count,
      net: t.net + Number(r.net),
      items_sold: t.items_sold + r.items_sold,
    }),
    { sales_count: 0, net: 0, items_sold: 0 }
  );

  return { from, to, data: rows, totals: { ...totals, net: totals.net.toFixed(2) } };
}

async function getPerformanceReport(db, query = {}, now = new Date()) {
  const { from, to } = resolveRange(query, now);

  const sales = await db.query(
    `SELECT u.id, u.full_name, u.role, u.is_active,
              COUNT(s.id)::int AS sales_count,
              COALESCE(SUM(s.total), 0) AS gross,
              COALESCE(SUM(s.discount_amount + s.loyalty_discount), 0) AS discounts,
              COALESCE(SUM(si.qty), 0)::int AS items_sold,
              COALESCE(SUM(rf.refunded), 0) AS refunded
       FROM users u
       LEFT JOIN sales s ON s.cashier_id = u.id
                        AND s.created_at >= $1 AND s.created_at < $2
       LEFT JOIN (SELECT sale_id, SUM(quantity) AS qty FROM sale_items GROUP BY sale_id) si ON si.sale_id = s.id
       LEFT JOIN (SELECT sale_id, SUM(total_refund) AS refunded FROM refunds GROUP BY sale_id) rf ON rf.sale_id = s.id
       GROUP BY u.id, u.full_name, u.role, u.is_active
       ORDER BY gross DESC, u.full_name`,
    [dayStart(from), nextDay(to)]
  );

  const attendance = await db.query(
    'SELECT user_id, clock_in, clock_out FROM attendance WHERE clock_in >= $1 AND clock_in < $2',
    [dayStart(from), nextDay(to)]
  );

  return buildPerformance({ staff: sales.rows, attendance: attendance.rows, from, to, now });
}

// ---------------------------------------------------------------------------
// Inventory valuation
// ---------------------------------------------------------------------------

// how many categories to show on their own (the rest are grouped as "All other")
const parseTopN = (value) => Math.min(Math.max(parseInt(value) || 10, 1), 2000);

function buildInventoryValuation({ totals, categories, topN }) {
  const shown = categories.slice(0, topN);
  const rest = categories.slice(topN);
  const sum = (key) => rest.reduce((n, c) => n + Number(c[key]), 0);
  const otherCategories = rest.length
    ? {
        name: `All other (${rest.length} categories)`,
        products: sum('products'),
        units: sum('units'),
        cost_value: sum('cost_value').toFixed(2),
        retail_value: sum('retail_value').toFixed(2),
      }
    : null;

  const t = totals;
  const costBasisRetail = Number(t.retail_value_with_cost);
  const profit = costBasisRetail - Number(t.cost_value);

  return {
    total_units: t.total_units,
    products_in_stock: t.products_in_stock,
    missing_cost: t.missing_cost,
    cost_value: t.cost_value,
    retail_value: t.retail_value,
    // profit and margin only compare products that have a cost price
    potential_profit: profit.toFixed(2),
    margin_percent: costBasisRetail > 0 ? Number(((profit / costBasisRetail) * 100).toFixed(1)) : null,
    by_category: shown,
    other_categories: otherCategories,
    category_count: categories.length,
  };
}

async function getInventoryValuationReport(db, topN = 10) {
  const totals = await db.query(
    `SELECT
         COALESCE(SUM(stock_quantity), 0)::int AS total_units,
         COUNT(*) FILTER (WHERE stock_quantity > 0)::int AS products_in_stock,
         COUNT(*) FILTER (WHERE stock_quantity > 0 AND cost_price IS NULL)::int AS missing_cost,
         COALESCE(SUM(stock_quantity * cost_price), 0) AS cost_value,
         COALESCE(SUM(stock_quantity * selling_price), 0) AS retail_value,
         COALESCE(SUM(stock_quantity * selling_price) FILTER (WHERE cost_price IS NOT NULL), 0) AS retail_value_with_cost
       FROM products
       WHERE is_active = TRUE AND stock_quantity > 0`
  );

  // every category with stock, biggest first (the screen shows the top N and groups the rest)
  const allCategories = await db.query(
    `SELECT COALESCE(c.name, 'Uncategorized') AS name,
              COUNT(*)::int AS products,
              COALESCE(SUM(p.stock_quantity), 0)::int AS units,
              COALESCE(SUM(p.stock_quantity * p.cost_price), 0) AS cost_value,
              COALESCE(SUM(p.stock_quantity * p.selling_price), 0) AS retail_value
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.is_active = TRUE AND p.stock_quantity > 0
       GROUP BY 1
       ORDER BY retail_value DESC`
  );

  return buildInventoryValuation({ totals: totals.rows[0], categories: allCategories.rows, topN });
}

module.exports = {
  isDate,
  dayString,
  dayStart,
  nextDay,
  resolveRange,
  parseTopN,
  buildPerformance,
  getPerformanceReport,
  buildInventoryValuation,
  getInventoryValuationReport,
};
