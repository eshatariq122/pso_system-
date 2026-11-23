const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');
const { takeFromBatches } = require('../utils/batches');

const router = express.Router();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// POST /api/stock/adjust
// body: { product_id, mode: 'add' | 'remove' | 'set', quantity, reason }
router.post('/adjust', async (req, res) => {
  const { product_id, mode, quantity, reason } = req.body;
  let client;
  try {
    const productId = Number(product_id);
    const qty = Number(quantity);
    const note = String(reason || '').trim();

    if (!Number.isInteger(productId)) throw new HttpError(400, 'Invalid product');
    if (!['add', 'remove', 'set'].includes(mode)) throw new HttpError(400, 'mode must be add, remove or set');
    if (!Number.isInteger(qty) || qty < 0 || (mode !== 'set' && qty === 0)) {
      throw new HttpError(400, 'Quantity must be a whole number (above 0 for add/remove)');
    }
    if (!note) throw new HttpError(400, 'A reason is required');

    client = await pool.connect();
    await client.query('BEGIN');

    // Lock the product so a sale at the same moment cannot clash with this change
    const found = await client.query(
      'SELECT id, stock_quantity FROM products WHERE id = $1 AND is_active = TRUE FOR UPDATE',
      [productId]
    );
    if (found.rowCount === 0) throw new HttpError(404, 'Product not found');

    const current = found.rows[0].stock_quantity;
    const delta = mode === 'add' ? qty : mode === 'remove' ? -qty : qty - current;

    if (delta === 0) throw new HttpError(400, `Stock is already ${current}`);
    if (current + delta < 0) throw new HttpError(400, `Cannot remove ${-delta}: only ${current} in stock`);

    // Removing stock: expired batches go first, then stock without a batch, then the oldest good batches
    if (delta < 0) {
      let left = -delta;
      const tracked = await client.query(
        'SELECT COALESCE(SUM(quantity_remaining), 0)::int AS tracked FROM product_batches WHERE product_id = $1',
        [productId]
      );
      const untracked = Math.max(0, current - tracked.rows[0].tracked);
      left -= await takeFromBatches(client, productId, left, 'expired');
      left -= Math.min(left, untracked);
      if (left > 0) await takeFromBatches(client, productId, left, 'sellable');
    }
    const updated = await client.query(
      'UPDATE products SET stock_quantity = stock_quantity + $1, updated_at = NOW() WHERE id = $2 RETURNING stock_quantity',
      [delta, productId]
    );
    const movement = await client.query(
      `INSERT INTO stock_movements
        (product_id, movement_type, quantity_change, stock_after, reason, reference_type)
       VALUES ($1, 'adjustment', $2, $3, $4, 'adjustment') RETURNING *`,
      [productId, delta, updated.rows[0].stock_quantity, note]
    );

    await client.query('COMMIT');
    res.status(201).json({ movement: movement.rows[0], stock_quantity: updated.rows[0].stock_quantity });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    handleError(res, err);
  } finally {
    if (client) client.release();
  }
});

// GET /api/stock/movements?search=&type=&product_id=&from=&to=&page=1&limit=20
router.get('/movements', async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    const where = ['TRUE'];
    const params = [];

    if (req.query.search) {
      params.push(`%${String(req.query.search).trim()}%`);
      where.push(`(p.brand_name ILIKE $${params.length} OR p.sku ILIKE $${params.length})`);
    }
    if (req.query.type) {
      params.push(req.query.type);
      where.push(`m.movement_type = $${params.length}`);
    }
    if (req.query.product_id) {
      params.push(parseInt(req.query.product_id));
      where.push(`m.product_id = $${params.length}`);
    }
    if (req.query.from) {
      params.push(req.query.from);
      where.push(`m.created_at >= $${params.length}::date`);
    }
    if (req.query.to) {
      params.push(req.query.to);
      where.push(`m.created_at < ($${params.length}::date + 1)`);
    }
    const whereSql = where.join(' AND ');

    const fromSql = `
      FROM stock_movements m
      JOIN products p ON p.id = m.product_id
      LEFT JOIN sales s ON m.reference_type = 'sale' AND s.id = m.reference_id
      LEFT JOIN refunds r ON m.reference_type = 'refund' AND r.id = m.reference_id
      LEFT JOIN purchase_orders po ON m.reference_type = 'purchase_order' AND po.id = m.reference_id`;

    const count = await pool.query(`SELECT COUNT(*)::int AS total ${fromSql} WHERE ${whereSql}`, params);
    const total = count.rows[0].total;

    const listParams = [...params, limit, (page - 1) * limit];
    const list = await pool.query(
      `SELECT m.*, p.brand_name, p.sku,
              CASE m.reference_type WHEN 'sale' THEN s.invoice_no WHEN 'refund' THEN r.refund_no WHEN 'purchase_order' THEN po.po_no END AS reference
       ${fromSql}
       WHERE ${whereSql}
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    res.json({ data: list.rows, page, limit, total, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;