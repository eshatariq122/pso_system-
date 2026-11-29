const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

// GET /api/credit/receivables?search=&overdue=true&page=1&limit=15
// Customers who owe money, oldest unpaid invoice first. "Overdue" = unpaid for more than 30 days.
router.get('/receivables', async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 15, 1), 100);
    const OVERDUE_DAYS = 30;

    const where = ['c.is_active = TRUE', 'c.balance_due > 0'];
    const params = [];
    if (req.query.search) {
      params.push(`%${String(req.query.search).trim()}%`);
      const n = params.length;
      where.push(`(c.name ILIKE $${n} OR c.phone ILIKE $${n} OR c.customer_no ILIKE $${n})`);
    }
    if (req.query.overdue === 'true') {
      where.push(`ou.oldest_unpaid < NOW() - INTERVAL '${OVERDUE_DAYS} days'`);
    }
    const whereSql = where.join(' AND ');

    const fromSql = `
      FROM customers c
      LEFT JOIN (
        SELECT customer_id, MIN(created_at) AS oldest_unpaid
        FROM sales WHERE credit_amount > credit_settled GROUP BY customer_id
      ) ou ON ou.customer_id = c.id`;

    const count = await pool.query(`SELECT COUNT(*)::int AS total ${fromSql} WHERE ${whereSql}`, params);
    const total = count.rows[0].total;

    const listParams = [...params, limit, (page - 1) * limit];
    const list = await pool.query(
      `SELECT c.id, c.customer_no, c.name, c.phone, c.credit_limit, c.balance_due,
              ou.oldest_unpaid,
              (CURRENT_DATE - ou.oldest_unpaid::date) AS days_outstanding
       ${fromSql}
       WHERE ${whereSql}
       ORDER BY ou.oldest_unpaid ASC NULLS LAST, c.name
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    const summary = await pool.query(
      `SELECT
         COALESCE((SELECT SUM(balance_due) FROM customers WHERE is_active = TRUE AND balance_due > 0), 0) AS total_outstanding,
         (SELECT COUNT(*)::int FROM customers WHERE is_active = TRUE AND balance_due > 0) AS customers_owing,
         COALESCE((SELECT SUM(credit_amount - credit_settled) FROM sales
                   WHERE credit_amount > credit_settled
                     AND created_at < NOW() - INTERVAL '${OVERDUE_DAYS} days'), 0) AS overdue_amount`
    );

    res.json({
      data: list.rows,
      summary: { ...summary.rows[0], overdue_days: OVERDUE_DAYS },
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;