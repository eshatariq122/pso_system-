const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const cents = (v) => Math.round(Number(v || 0) * 100);
const money = (c) => (c / 100).toFixed(2);
const METHODS = ['cash', 'card', 'bank_transfer', 'wallet'];

// Everything that happened in one shift, and how much cash should be in the drawer
async function summarize(db, shift) {
  const sales = await db.query(
    `SELECT COUNT(*)::int AS sales_count,
            COALESCE(SUM(total), 0) AS sales_total,
            COALESCE(SUM(change_given), 0) AS change_given,
            COALESCE(SUM(credit_amount), 0) AS credit_total
     FROM sales WHERE shift_id = $1`,
    [shift.id]
  );
  const paid = await db.query(
    `SELECT p.method, COALESCE(SUM(p.amount), 0) AS amount
     FROM payments p JOIN sales s ON s.id = p.sale_id
     WHERE s.shift_id = $1 GROUP BY p.method`,
    [shift.id]
  );
  const collected = await db.query(
    `SELECT method, COALESCE(SUM(-amount), 0) AS amount
     FROM credit_transactions
     WHERE shift_id = $1 AND type = 'payment' GROUP BY method`,
    [shift.id]
  );
  const refunds = await db.query(
    `SELECT COUNT(*)::int AS refund_count,
            COALESCE(SUM(total_refund), 0) AS refunds_total,
            COALESCE(SUM(CASE WHEN method = 'cash' THEN total_refund - credit_offset ELSE 0 END), 0) AS refunds_cash
     FROM refunds WHERE shift_id = $1`,
    [shift.id]
  );

  const toMap = (rows) => {
    const out = Object.fromEntries(METHODS.map((m) => [m, 0]));
    for (const r of rows) out[r.method] = cents(r.amount);
    return out;
  };
  const sold = toMap(paid.rows);
  const customerPaid = toMap(collected.rows);
  const s = sales.rows[0];
  const r = refunds.rows[0];

  // cash in the drawer = starting cash + cash from sales (minus change given back)
  //                      + cash received from customers who owed money - cash paid out for refunds
  const cashFromSales = sold.cash - cents(s.change_given);
  const expected = cents(shift.opening_cash) + cashFromSales + customerPaid.cash - cents(r.refunds_cash);

  const asMoney = (map) => Object.fromEntries(Object.entries(map).map(([k, v]) => [k, money(v)]));
  return {
    sales_count: s.sales_count,
    sales_total: s.sales_total,
    credit_total: s.credit_total,
    change_given: s.change_given,
    sales_by_method: asMoney(sold),
    customer_payments: asMoney(customerPaid),
    refund_count: r.refund_count,
    refunds_total: r.refunds_total,
    refunds_cash: r.refunds_cash,
    cash_from_sales: money(cashFromSales),
    expected_cash: money(expected),
  };
}

// GET /api/shifts/current  (my open shift, if any, with live numbers)
router.get('/current', async (req, res) => {
  try {
    const found = await pool.query("SELECT * FROM shifts WHERE user_id = $1 AND status = 'open'", [req.user.id]);
    if (found.rowCount === 0) return res.json({ shift: null });
    res.json({ shift: found.rows[0], summary: await summarize(pool, found.rows[0]) });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/shifts/open   body: { opening_cash }
router.post('/open', async (req, res) => {
  try {
    const raw = req.body.opening_cash;
    const opening = raw === undefined || raw === '' ? NaN : Number(raw);
    if (Number.isNaN(opening) || opening < 0) {
      return res.status(400).json({ error: 'Enter the cash you are starting with (0 or more)' });
    }

    const already = await pool.query("SELECT id FROM shifts WHERE user_id = $1 AND status = 'open'", [req.user.id]);
    if (already.rowCount > 0) return res.status(409).json({ error: 'You already have an open shift' });

    const result = await pool.query(
      'INSERT INTO shifts (user_id, opening_cash) VALUES ($1, $2) RETURNING *',
      [req.user.id, opening]
    );

    // opening a shift also clocks the person in, if they are not already
    await pool.query(
      `INSERT INTO attendance (user_id)
       SELECT $1::int WHERE NOT EXISTS (SELECT 1 FROM attendance WHERE user_id = $1::int AND clock_out IS NULL)`,
      [req.user.id]
    );

    res.status(201).json({ shift: result.rows[0], summary: await summarize(pool, result.rows[0]) });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'You already have an open shift' });
    handleError(res, err);
  }
});

// GET /api/shifts?user_id=&status=&page=1&limit=15   (cashiers only ever see their own)
router.get('/', async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 15, 1), 100);
    const where = ['TRUE'];
    const params = [];

    if (req.user.role === 'admin') {
      if (req.query.user_id) {
        params.push(parseInt(req.query.user_id));
        where.push(`sh.user_id = $${params.length}`);
      }
    } else {
      params.push(req.user.id);
      where.push(`sh.user_id = $${params.length}`);
    }
    if (req.query.status === 'open' || req.query.status === 'closed') {
      params.push(req.query.status);
      where.push(`sh.status = $${params.length}`);
    }
    const whereSql = where.join(' AND ');

    const count = await pool.query(`SELECT COUNT(*)::int AS total FROM shifts sh WHERE ${whereSql}`, params);
    const total = count.rows[0].total;

    const listParams = [...params, limit, (page - 1) * limit];
    const list = await pool.query(
      `SELECT sh.*, u.full_name,
              COALESCE(sa.sales_count, 0) AS sales_count,
              COALESCE(sa.sales_total, 0) AS sales_total
       FROM shifts sh
       JOIN users u ON u.id = sh.user_id
       LEFT JOIN (
         SELECT shift_id, COUNT(*)::int AS sales_count, SUM(total) AS sales_total
         FROM sales WHERE shift_id IS NOT NULL GROUP BY shift_id
       ) sa ON sa.shift_id = sh.id
       WHERE ${whereSql}
       ORDER BY sh.opened_at DESC, sh.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );
    res.json({ data: list.rows, page, limit, total, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/shifts/:id  (one shift with its full summary)
router.get('/:id', async (req, res) => {
  try {
    const found = await pool.query(
      'SELECT sh.*, u.full_name FROM shifts sh JOIN users u ON u.id = sh.user_id WHERE sh.id = $1',
      [req.params.id]
    );
    if (found.rowCount === 0) return res.status(404).json({ error: 'Shift not found' });
    const shift = found.rows[0];
    if (req.user.role !== 'admin' && shift.user_id !== req.user.id) {
      return res.status(403).json({ error: 'This is not your shift' });
    }
    res.json({ shift, summary: await summarize(pool, shift) });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/shifts/:id/close   body: { counted_cash, notes }
router.post('/:id/close', async (req, res) => {
  let client;
  try {
    const id = Number(req.params.id);
    const raw = req.body.counted_cash;
    const counted = raw === undefined || raw === '' ? NaN : Number(raw);
    if (!Number.isInteger(id)) throw new HttpError(400, 'Invalid shift');
    if (Number.isNaN(counted) || counted < 0) throw new HttpError(400, 'Enter the cash you counted (0 or more)');

    client = await pool.connect();
    await client.query('BEGIN');

    const found = await client.query('SELECT * FROM shifts WHERE id = $1 FOR UPDATE', [id]);
    if (found.rowCount === 0) throw new HttpError(404, 'Shift not found');
    const shift = found.rows[0];
    if (shift.user_id !== req.user.id && req.user.role !== 'admin') throw new HttpError(403, 'This is not your shift');
    if (shift.status !== 'open') throw new HttpError(400, 'This shift is already closed');

    const summary = await summarize(client, shift);
    const expectedCents = cents(summary.expected_cash);
    const countedCents = cents(counted);

    const updated = await client.query(
      `UPDATE shifts
       SET status = 'closed', closed_at = NOW(), closed_by = $1,
           counted_cash = $2, expected_cash = $3, difference = $4, notes = $5
       WHERE id = $6 RETURNING *`,
      [
        req.user.id, counted, money(expectedCents), money(countedCents - expectedCents),
        String(req.body.notes || '').trim() || null, id,
      ]
    );

    await client.query('COMMIT');
    res.json({ shift: updated.rows[0], summary });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    handleError(res, err);
  } finally {
    if (client) client.release();
  }
});

module.exports = router;