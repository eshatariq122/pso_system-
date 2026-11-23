const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

const toCents = (v) => Math.round(Number(v) * 100);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

async function fetchOrder(db, id) {
  const po = await db.query(
    `SELECT po.*, s.name AS supplier_name
     FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id
     WHERE po.id = $1`,
    [id]
  );
  if (po.rowCount === 0) return null;
  const items = await db.query(
    `SELECT i.*, p.brand_name, p.sku, p.pack_size
     FROM purchase_order_items i JOIN products p ON p.id = i.product_id
     WHERE i.purchase_order_id = $1 ORDER BY i.id`,
    [id]
  );
  return { ...po.rows[0], items: items.rows };
}

// GET /api/purchase-orders?search=&status=&supplier_id=&from=&to=&page=1&limit=15
router.get('/', async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 15, 1), 100);
    const where = ['TRUE'];
    const params = [];

    if (req.query.search) {
      params.push(`%${String(req.query.search).trim()}%`);
      where.push(`(po.po_no ILIKE $${params.length} OR s.name ILIKE $${params.length} OR po.invoice_no ILIKE $${params.length})`);
    }
    if (req.query.status) {
      params.push(req.query.status);
      where.push(`po.status = $${params.length}`);
    }
    if (req.query.supplier_id) {
      params.push(parseInt(req.query.supplier_id));
      where.push(`po.supplier_id = $${params.length}`);
    }
    if (req.query.from) {
      params.push(req.query.from);
      where.push(`po.created_at >= $${params.length}::date`);
    }
    if (req.query.to) {
      params.push(req.query.to);
      where.push(`po.created_at < ($${params.length}::date + 1)`);
    }
    const whereSql = where.join(' AND ');
    const fromSql = 'FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id';

    const count = await pool.query(`SELECT COUNT(*)::int AS total ${fromSql} WHERE ${whereSql}`, params);
    const total = count.rows[0].total;

    const listParams = [...params, limit, (page - 1) * limit];
    const list = await pool.query(
      `SELECT po.*, s.name AS supplier_name,
              (SELECT COUNT(*)::int FROM purchase_order_items WHERE purchase_order_id = po.id) AS item_count
       ${fromSql}
       WHERE ${whereSql}
       ORDER BY po.created_at DESC, po.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    res.json({ data: list.rows, page, limit, total, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/purchase-orders/:id
router.get('/:id', async (req, res) => {
  try {
    const order = await fetchOrder(pool, req.params.id);
    if (!order) return res.status(404).json({ error: 'Purchase order not found' });
    res.json(order);
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/purchase-orders
// body: { supplier_id, invoice_no, notes, items: [{ product_id, quantity, unit_cost }] }
router.post('/', async (req, res) => {
  const { supplier_id, invoice_no, notes, items } = req.body;
  let client;
  try {
    const supplierId = Number(supplier_id);
    if (!Number.isInteger(supplierId)) throw new HttpError(400, 'Choose a supplier');
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Add at least one product');

    const seen = new Set();
    let totalCents = 0;
    const lines = items.map((it) => {
      const productId = Number(it.product_id);
      const qty = Number(it.quantity);
      const cost = Number(it.unit_cost);
      if (!Number.isInteger(productId)) throw new HttpError(400, 'Invalid product in the list');
      if (!Number.isInteger(qty) || qty <= 0) throw new HttpError(400, 'Quantities must be whole numbers above 0');
      if (it.unit_cost === '' || it.unit_cost === null || Number.isNaN(cost) || cost < 0) {
        throw new HttpError(400, 'Every product needs a unit cost (0 or more)');
      }
      if (seen.has(productId)) throw new HttpError(400, 'A product is listed twice');
      seen.add(productId);
      totalCents += qty * toCents(cost);
      return { productId, qty, cost };
    });

    client = await pool.connect();
    await client.query('BEGIN');

    const supplier = await client.query('SELECT id FROM suppliers WHERE id = $1 AND is_active = TRUE', [supplierId]);
    if (supplier.rowCount === 0) throw new HttpError(400, 'Supplier not found');

    const ids = lines.map((l) => l.productId);
    const products = await client.query(
      'SELECT id FROM products WHERE id = ANY($1::int[]) AND is_active = TRUE',
      [ids]
    );
    if (products.rowCount !== ids.length) throw new HttpError(400, 'One or more products were not found');

    const po = await client.query(
      `INSERT INTO purchase_orders (supplier_id, invoice_no, notes, total_cost)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [supplierId, String(invoice_no || '').trim() || null, String(notes || '').trim() || null, totalCents / 100]
    );
    const poId = po.rows[0].id;

    for (const l of lines) {
      await client.query(
        `INSERT INTO purchase_order_items (purchase_order_id, product_id, quantity_ordered, unit_cost)
         VALUES ($1, $2, $3, $4)`,
        [poId, l.productId, l.qty, l.cost]
      );
    }

    await client.query('COMMIT');
    res.status(201).json(await fetchOrder(client, poId));
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    handleError(res, err);
  } finally {
    if (client) client.release();
  }
});

// POST /api/purchase-orders/:id/receive
// body: { invoice_no, items: [{ item_id, quantity_received, unit_cost, batch_no, expiry_date }] }
router.post('/:id/receive', async (req, res) => {
  const poId = Number(req.params.id);
  const { invoice_no, items } = req.body;
  let client;
  try {
    if (!Number.isInteger(poId)) throw new HttpError(400, 'Invalid purchase order');
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'No items to receive');

    client = await pool.connect();
    await client.query('BEGIN');

    const po = await client.query('SELECT * FROM purchase_orders WHERE id = $1 FOR UPDATE', [poId]);
    if (po.rowCount === 0) throw new HttpError(404, 'Purchase order not found');
    if (po.rows[0].status !== 'ordered') throw new HttpError(400, 'This order is already received or cancelled');

    const today = (await client.query("SELECT TO_CHAR(CURRENT_DATE, 'YYYY-MM-DD') AS today")).rows[0].today;

    const poItems = await client.query(
      `SELECT i.*, p.brand_name
       FROM purchase_order_items i JOIN products p ON p.id = i.product_id
       WHERE i.purchase_order_id = $1
       ORDER BY i.product_id FOR UPDATE OF i`,
      [poId]
    );

    const byId = new Map(items.map((it) => [Number(it.item_id), it]));
    let anyReceived = false;
    let totalCents = 0;

    for (const item of poItems.rows) {
      const input = byId.get(item.id) || {};
      const qty = input.quantity_received === undefined || input.quantity_received === '' ? 0 : Number(input.quantity_received);
      if (!Number.isInteger(qty) || qty < 0) throw new HttpError(400, `Invalid quantity for ${item.brand_name}`);

      const cost =
        input.unit_cost === undefined || input.unit_cost === '' ? Number(item.unit_cost) : Number(input.unit_cost);
      if (Number.isNaN(cost) || cost < 0) throw new HttpError(400, `Invalid unit cost for ${item.brand_name}`);

      const batchNo = String(input.batch_no || '').trim() || null;
      const expiry = String(input.expiry_date || '').trim() || null;
      if (expiry) {
        if (!isValidDate(expiry)) throw new HttpError(400, `Invalid expiry date for ${item.brand_name}`);
        if (expiry < today) throw new HttpError(400, `${item.brand_name} has an expiry date in the past`);
      }

      if (qty === 0) {
        await client.query('UPDATE purchase_order_items SET quantity_received = 0 WHERE id = $1', [item.id]);
        continue;
      }
      anyReceived = true;
      totalCents += qty * toCents(cost);

      // Lock the product, add the stock, remember the latest purchase cost
      await client.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [item.product_id]);
      const updated = await client.query(
        `UPDATE products
         SET stock_quantity = stock_quantity + $1, cost_price = $2, updated_at = NOW()
         WHERE id = $3 RETURNING stock_quantity`,
        [qty, cost, item.product_id]
      );
      await client.query(
        `INSERT INTO stock_movements
          (product_id, movement_type, quantity_change, stock_after, reason, reference_type, reference_id)
         VALUES ($1, 'purchase', $2, $3, $4, 'purchase_order', $5)`,
        [item.product_id, qty, updated.rows[0].stock_quantity, batchNo ? `Batch ${batchNo}` : null, poId]
      );
      await client.query(
        `INSERT INTO product_batches
          (product_id, batch_no, expiry_date, quantity_received, quantity_remaining, cost_price, purchase_order_item_id)
         VALUES ($1, $2, $3, $4, $4, $5, $6)`,
        [item.product_id, batchNo, expiry, qty, cost, item.id]
      );
      await client.query(
        `UPDATE purchase_order_items
         SET quantity_received = $1, unit_cost = $2, batch_no = $3, expiry_date = $4
         WHERE id = $5`,
        [qty, cost, batchNo, expiry, item.id]
      );
    }

    if (!anyReceived) {
      throw new HttpError(400, 'Enter a received quantity for at least one item (or cancel the order)');
    }

    await client.query(
      `UPDATE purchase_orders
       SET status = 'received', received_at = NOW(), total_cost = $1,
           invoice_no = COALESCE(NULLIF($2, ''), invoice_no)
       WHERE id = $3`,
      [totalCents / 100, String(invoice_no || '').trim(), poId]
    );

    await client.query('COMMIT');
    res.json(await fetchOrder(client, poId));
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    handleError(res, err);
  } finally {
    if (client) client.release();
  }
});

// POST /api/purchase-orders/:id/cancel
router.post('/:id/cancel', async (req, res) => {
  try {
    const result = await pool.query(
      "UPDATE purchase_orders SET status = 'cancelled' WHERE id = $1 AND status = 'ordered' RETURNING id",
      [req.params.id]
    );
    if (result.rowCount === 0) {
      return res.status(400).json({ error: 'Only orders that are still waiting can be cancelled' });
    }
    res.json(await fetchOrder(pool, req.params.id));
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;