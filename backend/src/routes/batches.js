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

// GET /api/batches/expiry?status=&days=90&search=&page=1&limit=15
// status: 'expired' | 'soon' | (empty = both)
router.get('/expiry', async (req, res) => {
  try {
    const days = Math.min(Math.max(parseInt(req.query.days) || 90, 1), 730);
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 15, 1), 100);
    const status = req.query.status;

    const where = ['b.quantity_remaining > 0', 'b.expiry_date IS NOT NULL'];
    const params = [];

    if (status === 'expired') {
      where.push('b.expiry_date < CURRENT_DATE');
    } else {
      params.push(days);
      const n = params.length;
      where.push(
        status === 'soon'
          ? `b.expiry_date >= CURRENT_DATE AND b.expiry_date <= CURRENT_DATE + $${n}::int`
          : `b.expiry_date <= CURRENT_DATE + $${n}::int`
      );
    }
    if (req.query.search) {
      params.push(`%${String(req.query.search).trim()}%`);
      const n = params.length;
      where.push(`(p.brand_name ILIKE $${n} OR p.sku ILIKE $${n} OR b.batch_no ILIKE $${n})`);
    }
    const whereSql = where.join(' AND ');
    const fromSql = 'FROM product_batches b JOIN products p ON p.id = b.product_id';

    const count = await pool.query(`SELECT COUNT(*)::int AS total ${fromSql} WHERE ${whereSql}`, params);
    const total = count.rows[0].total;

    const listParams = [...params, limit, (page - 1) * limit];
    const list = await pool.query(
      `SELECT b.id, b.product_id, b.batch_no, b.expiry_date, b.quantity_remaining, b.cost_price,
              p.brand_name, p.sku, p.pack_size,
              (b.expiry_date - CURRENT_DATE) AS days_left
       ${fromSql}
       WHERE ${whereSql}
       ORDER BY b.expiry_date ASC, b.id
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    const summary = await pool.query(
      `SELECT
         COALESCE(SUM(quantity_remaining) FILTER (WHERE expiry_date < CURRENT_DATE), 0)::int AS expired_units,
         COALESCE(SUM(quantity_remaining * COALESCE(cost_price, 0)) FILTER (WHERE expiry_date < CURRENT_DATE), 0) AS expired_value,
         COALESCE(SUM(quantity_remaining) FILTER (WHERE expiry_date >= CURRENT_DATE AND expiry_date <= CURRENT_DATE + $1::int), 0)::int AS soon_units,
         COALESCE(SUM(quantity_remaining * COALESCE(cost_price, 0)) FILTER (WHERE expiry_date >= CURRENT_DATE AND expiry_date <= CURRENT_DATE + $1::int), 0) AS soon_value
       FROM product_batches
       WHERE quantity_remaining > 0 AND expiry_date IS NOT NULL`,
      [days]
    );

    res.json({
      data: list.rows,
      summary: { ...summary.rows[0], days },
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/batches/:id/write-off   body: { reason }
// Removes whatever is left of a batch from stock (expired, recalled, damaged...)
router.post('/:id/write-off', async (req, res) => {
  const batchId = Number(req.params.id);
  let client;
  try {
    if (!Number.isInteger(batchId)) throw new HttpError(400, 'Invalid batch');
    const extra = String(req.body.reason || '').trim();

    client = await pool.connect();
    await client.query('BEGIN');

    const batch = await client.query(
      `SELECT b.*, (b.expiry_date IS NOT NULL AND b.expiry_date < CURRENT_DATE) AS is_expired
       FROM product_batches b WHERE b.id = $1 FOR UPDATE`,
      [batchId]
    );
    if (batch.rowCount === 0) throw new HttpError(404, 'Batch not found');
    const b = batch.rows[0];
    if (b.quantity_remaining <= 0) throw new HttpError(400, 'Nothing left in this batch');

    const product = await client.query('SELECT stock_quantity FROM products WHERE id = $1 FOR UPDATE', [b.product_id]);
    if (product.rows[0].stock_quantity < b.quantity_remaining) {
      throw new HttpError(400, 'Stock level does not match this batch. Do a stock count first.');
    }

    const qty = b.quantity_remaining;
    const updated = await client.query(
      'UPDATE products SET stock_quantity = stock_quantity - $1, updated_at = NOW() WHERE id = $2 RETURNING stock_quantity',
      [qty, b.product_id]
    );
    await client.query('UPDATE product_batches SET quantity_remaining = 0 WHERE id = $1', [batchId]);

    const reason = [
      b.is_expired ? 'Expired stock written off' : 'Batch written off',
      b.batch_no ? `batch ${b.batch_no}` : null,
      extra || null,
    ].filter(Boolean).join(' · ');

    await client.query(
      `INSERT INTO stock_movements
        (product_id, movement_type, quantity_change, stock_after, reason, reference_type)
       VALUES ($1, 'adjustment', $2, $3, $4, 'adjustment')`,
      [b.product_id, -qty, updated.rows[0].stock_quantity, reason]
    );

    await client.query('COMMIT');
    res.json({ written_off: qty, stock_quantity: updated.rows[0].stock_quantity });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    handleError(res, err);
  } finally {
    if (client) client.release();
  }
});

module.exports = router;