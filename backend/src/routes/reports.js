const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const dayString = (d) => d.toLocaleDateString('en-CA'); // YYYY-MM-DD

// the start of a day, and the start of the next day (in the server's own time zone)
const dayStart = (str) => new Date(`${str}T00:00:00`);
const nextDay = (str) => {
  const d = dayStart(str);
  d.setDate(d.getDate() + 1);
  return d;
};

// GET /api/reports/performance?from=2026-11-01&to=2026-11-30   (sales per employee)
router.get('/performance', async (req, res) => {
  try {
    const today = new Date();
    const monthAgo = new Date(today.getTime() - 29 * 86400000);
    const from = isDate(req.query.from) ? req.query.from : dayString(monthAgo);
    const to = isDate(req.query.to) ? req.query.to : dayString(today);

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