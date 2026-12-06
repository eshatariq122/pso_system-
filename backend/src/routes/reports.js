const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

const GROUPS = ['day', 'week', 'month', 'year'];
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

// ---------- date helpers (all in the server's own time zone) ----------
const dayStart = (str) => new Date(`${str}T00:00:00`);
const nextDay = (str) => {
  const d = dayStart(str);
  d.setDate(d.getDate() + 1);
  return d;
};
const fmtLocal = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (str, n) => {
  const d = dayStart(str);
  d.setDate(d.getDate() + n);
  return fmtLocal(d);
};
const daysBetween = (from, to) => Math.round((dayStart(to) - dayStart(from)) / 86400000) + 1;
// the value of a DATE column, whether the driver gives text or a Date
const dayKey = (v) => (typeof v === 'string' ? v.slice(0, 10) : fmtLocal(new Date(v)));

function readRange(req) {
  const today = new Date();
  let from = isDate(req.query.from) ? req.query.from : fmtLocal(new Date(today.getTime() - 29 * 86400000));
  let to = isDate(req.query.to) ? req.query.to : fmtLocal(today);
  if (from > to) [from, to] = [to, from];
  return { from, to };
}

// the first day of the day / week (Monday) / month / year that a date falls in
function bucketOf(dayStr, group) {
  const d = dayStart(dayStr);
  if (group === 'week') d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  else if (group === 'month') d.setDate(1);
  else if (group === 'year') {
    d.setMonth(0);
    d.setDate(1);
  }
  return fmtLocal(d);
}

// every bucket between two dates, so days with no sales still show up as zero
function bucketKeys(from, to, group) {
  const keys = [];
  let cursor = bucketOf(from, group);
  while (cursor <= to) {
    keys.push(cursor);
    const d = dayStart(cursor);
    if (group === 'day') d.setDate(d.getDate() + 1);
    else if (group === 'week') d.setDate(d.getDate() + 7);
    else if (group === 'month') d.setMonth(d.getMonth() + 1);
    else d.setFullYear(d.getFullYear() + 1);
    cursor = fmtLocal(d);
  }
  return keys;
}

function chooseGroup(requested, days) {
  let group = GROUPS.includes(requested) ? requested : days <= 31 ? 'day' : days <= 120 ? 'week' : days <= 800 ? 'month' : 'year';
  if (group === 'day' && days > 400) group = 'week';
  if (group === 'week' && days > 1100) group = 'month';
  return group;
}

const toC = (v) => Math.round(Number(v || 0) * 100);
const m2 = (c) => (c / 100).toFixed(2);

// ---------- the main sales + profit calculation ----------
async function salesReport(from, to, requestedGroup) {
  const days = daysBetween(from, to);
  const group = chooseGroup(requestedGroup, days);
  const lo = dayStart(from);
  const hi = nextDay(to);

  const sales = await pool.query(
    `SELECT s.created_at::date AS day, COUNT(*)::int AS orders,
            COALESCE(SUM(s.total), 0) AS sales,
            COALESCE(SUM(s.discount_amount + s.loyalty_discount), 0) AS discounts
     FROM sales s WHERE s.created_at >= $1 AND s.created_at < $2
     GROUP BY s.created_at::date`,
    [lo, hi]
  );
  const items = await pool.query(
    `SELECT s.created_at::date AS day,
            COALESCE(SUM(si.line_total), 0) AS line_total,
            COALESCE(SUM(CASE WHEN si.cost_price IS NOT NULL THEN si.line_total ELSE 0 END), 0) AS with_cost,
            COALESCE(SUM(si.quantity * si.cost_price), 0) AS cogs
     FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE s.created_at >= $1 AND s.created_at < $2
     GROUP BY s.created_at::date`,
    [lo, hi]
  );
  const refunds = await pool.query(
    `SELECT r.created_at::date AS day, COUNT(*)::int AS refund_count, COALESCE(SUM(r.total_refund), 0) AS refunds
     FROM refunds r WHERE r.created_at >= $1 AND r.created_at < $2
     GROUP BY r.created_at::date`,
    [lo, hi]
  );
  const refundItems = await pool.query(
    `SELECT r.created_at::date AS day,
            COALESCE(SUM(CASE WHEN si.cost_price IS NOT NULL THEN ri.amount ELSE 0 END), 0) AS refunds_with_cost,
            COALESCE(SUM(CASE WHEN ri.restocked THEN ri.quantity * si.cost_price ELSE 0 END), 0) AS cogs_back
     FROM refund_items ri
     JOIN refunds r ON r.id = ri.refund_id
     JOIN sale_items si ON si.id = ri.sale_item_id
     WHERE r.created_at >= $1 AND r.created_at < $2
     GROUP BY r.created_at::date`,
    [lo, hi]
  );
  const expenses = await pool.query(
    `SELECT e.expense_date AS day, COALESCE(SUM(e.amount), 0) AS expenses
     FROM expenses e WHERE e.expense_date >= $1::date AND e.expense_date <= $2::date
     GROUP BY e.expense_date`,
    [from, to]
  );

  // add everything up into buckets (in whole cents, to avoid rounding drift)
  const blank = () => ({
    orders: 0, sales: 0, discounts: 0, line_total: 0, with_cost: 0, cogs: 0,
    refund_count: 0, refunds: 0, refunds_with_cost: 0, cogs_back: 0, expenses: 0,
  });
  const buckets = new Map(bucketKeys(from, to, group).map((k) => [k, blank()]));
  const put = (rows, fields) => {
    for (const r of rows) {
      const b = buckets.get(bucketOf(dayKey(r.day), group));
      if (!b) continue;
      for (const [out, src, kind] of fields) b[out] += kind === 'int' ? Number(r[src]) : toC(r[src]);
    }
  };
  put(sales.rows, [['orders', 'orders', 'int'], ['sales', 'sales'], ['discounts', 'discounts']]);
  put(items.rows, [['line_total', 'line_total'], ['with_cost', 'with_cost'], ['cogs', 'cogs']]);
  put(refunds.rows, [['refund_count', 'refund_count', 'int'], ['refunds', 'refunds']]);
  put(refundItems.rows, [['refunds_with_cost', 'refunds_with_cost'], ['cogs_back', 'cogs_back']]);
  put(expenses.rows, [['expenses', 'expenses']]);

  const figures = (b) => {
    const netRevenue = b.sales - b.refunds;
    const costedRevenue = b.with_cost - b.refunds_with_cost; // revenue from items that have a cost price
    const netCogs = b.cogs - b.cogs_back;
    const grossProfit = costedRevenue - netCogs; // profit on items with a known cost
    return {
      orders: b.orders,
      sales: m2(b.sales),
      refunds: m2(b.refunds),
      discounts: m2(b.discounts),
      net_revenue: m2(netRevenue),
      cogs: m2(netCogs),
      gross_profit: m2(grossProfit),
      missing_cost_revenue: m2(netRevenue - costedRevenue),
      expenses: m2(b.expenses),
      net_profit: m2(grossProfit - b.expenses),
      average_order: b.orders > 0 ? m2(Math.round(b.sales / b.orders)) : '0.00',
      margin_percent: costedRevenue > 0 ? Number(((grossProfit / costedRevenue) * 100).toFixed(1)) : null,
    };
  };

  const series = [...buckets.entries()].map(([bucket, b]) => ({ bucket, ...figures(b) }));
  const total = blank();
  for (const b of buckets.values()) for (const k of Object.keys(total)) total[k] += b[k];

  return { from, to, group, days, series, totals: figures(total) };
}

// GET /api/reports/sales?from=&to=&group=day|week|month|year
router.get('/sales', async (req, res) => {
  try {
    const { from, to } = readRange(req);
    if (daysBetween(from, to) > 1830) return res.status(400).json({ error: 'Please choose a range of 5 years or less' });
    res.json(await salesReport(from, to, req.query.group));
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/reports/compare?from=&to=&mode=previous|year   (this period against an earlier one)
router.get('/compare', async (req, res) => {
  try {
    const { from, to } = readRange(req);
    const days = daysBetween(from, to);
    if (days > 1830) return res.status(400).json({ error: 'Please choose a range of 5 years or less' });

    let prevFrom;
    let prevTo;
    if (req.query.mode === 'year') {
      const a = dayStart(from);
      const b = dayStart(to);
      a.setFullYear(a.getFullYear() - 1);
      b.setFullYear(b.getFullYear() - 1);
      prevFrom = fmtLocal(a);
      prevTo = fmtLocal(b);
    } else {
      prevTo = addDays(from, -1);
      prevFrom = addDays(prevTo, -(days - 1));
    }

    const current = await salesReport(from, to, 'year');
    const previous = await salesReport(prevFrom, prevTo, 'year');
    const pct = (now, before) => {
      const b = Number(before);
      return b === 0 ? null : Number((((Number(now) - b) / Math.abs(b)) * 100).toFixed(1));
    };
    const keys = ['sales', 'net_revenue', 'orders', 'average_order', 'gross_profit', 'expenses', 'net_profit'];
    res.json({
      current: { from, to, totals: current.totals },
      previous: { from: prevFrom, to: prevTo, totals: previous.totals },
      change: Object.fromEntries(keys.map((k) => [k, pct(current.totals[k], previous.totals[k])])),
    });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/reports/products?from=&to=&sort=revenue|quantity&limit=10   (best sellers and slow movers)
router.get('/products', async (req, res) => {
  try {
    const { from, to } = readRange(req);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 50);
    const sort = req.query.sort === 'quantity' ? 'qty' : 'revenue';
    const lo = dayStart(from);
    const hi = nextDay(to);

    const best = await pool.query(
      `SELECT si.product_id AS id, MAX(si.product_name) AS name, MAX(si.sku) AS sku,
              SUM(si.quantity - si.returned_quantity)::int AS qty,
              SUM(si.line_total - si.refunded_amount) AS revenue,
              SUM(CASE WHEN si.cost_price IS NOT NULL
                       THEN (si.line_total - si.refunded_amount) - (si.quantity - si.returned_quantity) * si.cost_price
                       ELSE 0 END) AS profit
       FROM sale_items si JOIN sales s ON s.id = si.sale_id
       WHERE s.created_at >= $1 AND s.created_at < $2 AND si.product_id IS NOT NULL
       GROUP BY si.product_id
       ORDER BY ${sort} DESC, name
       LIMIT $3`,
      [lo, hi, limit]
    );

    // products that are sitting on the shelf and not selling (the biggest money tied up first)
    const slow = await pool.query(
      `SELECT p.id, p.brand_name AS name, p.sku, p.stock_quantity,
              COALESCE(sold.qty, 0)::int AS qty_sold,
              p.stock_quantity * COALESCE(p.cost_price, p.selling_price) AS stock_value
       FROM products p
       LEFT JOIN (
         SELECT si.product_id, SUM(si.quantity - si.returned_quantity) AS qty
         FROM sale_items si JOIN sales s ON s.id = si.sale_id
         WHERE s.created_at >= $1 AND s.created_at < $2
         GROUP BY si.product_id
       ) sold ON sold.product_id = p.id
       WHERE p.is_active = TRUE AND p.stock_quantity > 0
       ORDER BY COALESCE(sold.qty, 0) ASC, stock_value DESC, p.brand_name
       LIMIT $3`,
      [lo, hi, limit]
    );

    res.json({ from, to, best: best.rows, slow: slow.rows });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/reports/categories?from=&to=&limit=10   (sales by product category)
router.get('/categories', async (req, res) => {
  try {
    const { from, to } = readRange(req);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 100);
    const result = await pool.query(
      `SELECT COALESCE(c.name, 'Uncategorized') AS name,
              SUM(si.quantity - si.returned_quantity)::int AS qty,
              SUM(si.line_total - si.refunded_amount) AS revenue
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       LEFT JOIN products p ON p.id = si.product_id
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE s.created_at >= $1 AND s.created_at < $2
       GROUP BY COALESCE(c.name, 'Uncategorized')
       ORDER BY revenue DESC, name`,
      [dayStart(from), nextDay(to)]
    );

    const shown = result.rows.slice(0, limit);
    const rest = result.rows.slice(limit);
    const other = rest.length
      ? {
          name: `All other (${rest.length} categories)`,
          qty: rest.reduce((n, r) => n + Number(r.qty), 0),
          revenue: m2(rest.reduce((n, r) => n + toC(r.revenue), 0)),
        }
      : null;
    const total = result.rows.reduce((n, r) => n + toC(r.revenue), 0);
    res.json({ from, to, data: shown, other, category_count: result.rows.length, total: m2(total) });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/reports/payments?from=&to=   (how customers paid)
router.get('/payments', async (req, res) => {
  try {
    const { from, to } = readRange(req);
    const lo = dayStart(from);
    const hi = nextDay(to);

    const paid = await pool.query(
      `SELECT p.method, COUNT(*)::int AS count, COALESCE(SUM(p.amount), 0) AS amount
       FROM payments p JOIN sales s ON s.id = p.sale_id
       WHERE s.created_at >= $1 AND s.created_at < $2
       GROUP BY p.method`,
      [lo, hi]
    );
    const extra = await pool.query(
      `SELECT COALESCE(SUM(change_given), 0) AS change_given,
              COALESCE(SUM(credit_amount), 0) AS credit,
              COALESCE(SUM(CASE WHEN credit_amount > 0 THEN 1 ELSE 0 END), 0)::int AS credit_count
       FROM sales WHERE created_at >= $1 AND created_at < $2`,
      [lo, hi]
    );
    const collected = await pool.query(
      `SELECT method, COUNT(*)::int AS count, COALESCE(SUM(-amount), 0) AS amount
       FROM credit_transactions
       WHERE type = 'payment' AND created_at >= $1 AND created_at < $2
       GROUP BY method`,
      [lo, hi]
    );

    const byMethod = Object.fromEntries(paid.rows.map((r) => [r.method, r]));
    const cash = byMethod.cash ? toC(byMethod.cash.amount) - toC(extra.rows[0].change_given) : 0; // cash kept, after change
    const rows = [
      { method: 'cash', label: 'Cash', count: byMethod.cash ? byMethod.cash.count : 0, cents: cash },
      { method: 'card', label: 'Card', count: byMethod.card ? byMethod.card.count : 0, cents: byMethod.card ? toC(byMethod.card.amount) : 0 },
      { method: 'bank_transfer', label: 'Bank transfer', count: byMethod.bank_transfer ? byMethod.bank_transfer.count : 0, cents: byMethod.bank_transfer ? toC(byMethod.bank_transfer.amount) : 0 },
      { method: 'wallet', label: 'Wallet', count: byMethod.wallet ? byMethod.wallet.count : 0, cents: byMethod.wallet ? toC(byMethod.wallet.amount) : 0 },
      { method: 'credit', label: 'On credit (not paid yet)', count: extra.rows[0].credit_count, cents: toC(extra.rows[0].credit) },
    ];
    const total = rows.reduce((n, r) => n + r.cents, 0);

    res.json({
      from,
      to,
      total: m2(total),
      data: rows.map((r) => ({
        method: r.method,
        label: r.label,
        count: r.count,
        amount: m2(r.cents),
        percent: total > 0 ? Number(((r.cents / total) * 100).toFixed(1)) : 0,
      })),
      debt_collected: collected.rows.map((r) => ({ method: r.method, count: r.count, amount: m2(toC(r.amount)) })),
    });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/reports/performance?from=2026-11-01&to=2026-11-30   (sales per employee)
router.get('/performance', async (req, res) => {
  try {
    const { from, to } = readRange(req);

    const sales = await pool.query(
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

    const attendance = await pool.query(
      'SELECT user_id, clock_in, clock_out FROM attendance WHERE clock_in >= $1 AND clock_in < $2',
      [dayStart(from), nextDay(to)]
    );
    const hoursBy = new Map();
    for (const a of attendance.rows) {
      const end = a.clock_out ? new Date(a.clock_out) : new Date();
      const h = Math.max(0, (end - new Date(a.clock_in)) / 3600000);
      hoursBy.set(a.user_id, (hoursBy.get(a.user_id) || 0) + h);
    }

    const rows = sales.rows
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

    res.json({ from, to, data: rows, totals: { ...totals, net: totals.net.toFixed(2) } });
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;