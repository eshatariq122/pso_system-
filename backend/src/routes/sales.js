const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');
const { takeFromBatches } = require('../utils/batches');

const router = express.Router();

const METHODS = ['cash', 'card', 'bank_transfer', 'wallet'];
const toCents = (v) => Math.round(Number(v) * 100);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Loads one sale with its items, payments and refunds (used for receipts)
async function fetchSale(db, id) {
    const sale = await db.query(
    `SELECT s.*, c.name AS customer_name, c.customer_no, c.phone AS customer_phone
     FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
     WHERE s.id = $1`,
    [id]
  );
  if (sale.rowCount === 0) return null;
  const items = await db.query('SELECT * FROM sale_items WHERE sale_id = $1 ORDER BY id', [id]);
  const payments = await db.query('SELECT * FROM payments WHERE sale_id = $1 ORDER BY id', [id]);
  const refunds = await db.query('SELECT * FROM refunds WHERE sale_id = $1 ORDER BY id', [id]);
  const refundItems = await db.query(
    `SELECT ri.*, si.product_name
     FROM refund_items ri
     JOIN sale_items si ON si.id = ri.sale_item_id
     JOIN refunds r ON r.id = ri.refund_id
     WHERE r.sale_id = $1 ORDER BY ri.id`,
    [id]
  );
  return {
    ...sale.rows[0],
    items: items.rows,
    payments: payments.rows,
    refunds: refunds.rows.map((r) => ({
      ...r,
      items: refundItems.rows.filter((i) => i.refund_id === r.id),
    })),
  };
}

// POST /api/sales  (checkout)
router.post('/', async (req, res) => {
    const { items, discount, payments, note, customer_id } = req.body;
  let client;
  try {
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Cart is empty');
    if (!Array.isArray(payments) || payments.length === 0) throw new HttpError(400, 'At least one payment is required');

    // Merge duplicate products and validate quantities
    const qtyById = new Map();
    for (const it of items) {
      const id = Number(it.product_id);
      const qty = Number(it.quantity);
      if (!Number.isInteger(id) || !Number.isInteger(qty) || qty <= 0) {
        throw new HttpError(400, 'Each item needs a valid product_id and a whole-number quantity above 0');
      }
      qtyById.set(id, (qtyById.get(id) || 0) + qty);
    }

    // Validate payments
    let paidCents = 0;
    let cashCents = 0;
    for (const p of payments) {
      const amount = toCents(p.amount);
      if (!METHODS.includes(p.method)) throw new HttpError(400, `Payment method must be one of: ${METHODS.join(', ')}`);
      if (!(amount > 0)) throw new HttpError(400, 'Each payment amount must be above 0');
      paidCents += amount;
      if (p.method === 'cash') cashCents += amount;
    }

    client = await pool.connect();
    await client.query('BEGIN');

    // Lock the products so two cashiers cannot sell the same last unit
    const ids = [...qtyById.keys()].sort((a, b) => a - b);
    const found = await client.query(
      `SELECT id, sku, brand_name, selling_price, cost_price, tax_rate, stock_quantity, is_active
       FROM products WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`,
      [ids]
    );
    if (found.rowCount !== ids.length) throw new HttpError(400, 'One or more products were not found');

       // Units in expired batches cannot be sold
    const expiredRes = await client.query(
      `SELECT product_id, COALESCE(SUM(quantity_remaining), 0)::int AS expired
       FROM product_batches
       WHERE product_id = ANY($1::int[]) AND quantity_remaining > 0 AND expiry_date < CURRENT_DATE
       GROUP BY product_id`,
      [ids]
    );
    const expiredBy = new Map(expiredRes.rows.map((r) => [r.product_id, r.expired]));

    // Prices come from the database, never from the browser
    let subtotal = 0;
    const lines = [];
    for (const p of found.rows) {
      const qty = qtyById.get(p.id);
      if (!p.is_active) throw new HttpError(400, `${p.brand_name} is no longer available`);
            const expired = expiredBy.get(p.id) || 0;
      const sellable = p.stock_quantity - expired;
      if (sellable < qty) {
        throw new HttpError(
          400,
          `Not enough stock for ${p.brand_name} (available: ${sellable}${expired ? `, ${expired} expired` : ''})`
        );
      }
      const unit = toCents(p.selling_price);
      if (unit <= 0) throw new HttpError(400, `${p.brand_name} has no price set`);
      lines.push({ p, qty, unit, lineSub: unit * qty });
      subtotal += unit * qty;
    }

    // Discount (percent or fixed amount on the whole sale)
    let discountCents = 0;
    let discountType = null;
    let discountValue = null;
    if (discount && discount.type) {
      const v = Number(discount.value);
      if (!(v > 0)) throw new HttpError(400, 'Discount value must be above 0');
      if (discount.type === 'percent') {
        if (v > 100) throw new HttpError(400, 'Percent discount cannot exceed 100');
        discountCents = Math.round((subtotal * v) / 100);
      } else if (discount.type === 'fixed') {
        discountCents = toCents(v);
        if (discountCents > subtotal) throw new HttpError(400, 'Discount cannot exceed the subtotal');
      } else {
        throw new HttpError(400, 'Discount type must be "percent" or "fixed"');
      }
      discountType = discount.type;
      discountValue = v;
    }

    // Spread the discount across lines, then add tax on the discounted amount
    let allocated = 0;
    let taxCents = 0;
    lines.forEach((l, i) => {
      l.disc = i === lines.length - 1
        ? discountCents - allocated
        : Math.round((discountCents * l.lineSub) / subtotal);
      allocated += l.disc;
      l.tax = Math.round(((l.lineSub - l.disc) * Number(l.p.tax_rate)) / 100);
      l.total = l.lineSub - l.disc + l.tax;
      taxCents += l.tax;
    });

    const totalCents = subtotal - discountCents + taxCents;
    if (paidCents < totalCents) throw new HttpError(400, 'Payment is less than the total');
    const changeCents = paidCents - totalCents;
    if (changeCents > cashCents) throw new HttpError(400, 'Change can only be given from cash payments');

    // Save everything
        // Optional: attach the sale to a customer
    let customerId = null;
    if (customer_id !== undefined && customer_id !== null && customer_id !== '') {
      customerId = Number(customer_id);
      if (!Number.isInteger(customerId)) throw new HttpError(400, 'Invalid customer');
      const customerRow = await client.query('SELECT id FROM customers WHERE id = $1 AND is_active = TRUE', [customerId]);
      if (customerRow.rowCount === 0) throw new HttpError(400, 'Customer not found');
    }

    const saleResult = await client.query(
      `INSERT INTO sales
        (subtotal, discount_type, discount_value, discount_amount, tax_amount,
         total, amount_paid, change_given, note, customer_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [
        subtotal / 100, discountType, discountValue, discountCents / 100, taxCents / 100,
        totalCents / 100, paidCents / 100, changeCents / 100, note || null, customerId,
      ]
    );
    const saleId = saleResult.rows[0].id;

    for (const l of lines) {
      await client.query(
        `INSERT INTO sale_items
          (sale_id, product_id, sku, product_name, quantity, unit_price, cost_price,
           tax_rate, line_subtotal, discount_amount, tax_amount, line_total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          saleId, l.p.id, l.p.sku, l.p.brand_name, l.qty, l.unit / 100, l.p.cost_price,
          l.p.tax_rate, l.lineSub / 100, l.disc / 100, l.tax / 100, l.total / 100,
        ]
      );
            // oldest-expiry batches are used first; anything left comes from stock without a batch
      await takeFromBatches(client, l.p.id, l.qty, 'sellable');
      const updated = await client.query(
        'UPDATE products SET stock_quantity = stock_quantity - $1, updated_at = NOW() WHERE id = $2 RETURNING stock_quantity',
        [l.qty, l.p.id]
      );
      await client.query(
        `INSERT INTO stock_movements
          (product_id, movement_type, quantity_change, stock_after, reference_type, reference_id)
         VALUES ($1, 'sale', $2, $3, 'sale', $4)`,
        [l.p.id, -l.qty, updated.rows[0].stock_quantity, saleId]
      );
    }

    for (const p of payments) {
      await client.query('INSERT INTO payments (sale_id, method, amount) VALUES ($1,$2,$3)', [
        saleId, p.method, toCents(p.amount) / 100,
      ]);
    }

    await client.query('COMMIT');
    res.status(201).json(await fetchSale(client, saleId));
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    handleError(res, err);
  } finally {
    if (client) client.release();
  }
});

// GET /api/sales?page=1&limit=20&from=2026-11-01&to=2026-11-30&search=INV-0001
router.get('/', async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    const where = ['TRUE'];
    const params = [];

    if (req.query.search) {
      params.push(`%${String(req.query.search).trim()}%`);
      where.push(`s.invoice_no ILIKE $${params.length}`);
    }
        if (req.query.customer_id) {
      params.push(parseInt(req.query.customer_id));
      where.push(`s.customer_id = $${params.length}`);
    }
    if (req.query.from) {
      params.push(req.query.from);
      where.push(`s.created_at >= $${params.length}::date`);
    }
    if (req.query.to) {
      params.push(req.query.to);
      where.push(`s.created_at < ($${params.length}::date + 1)`);
    }
    const whereSql = where.join(' AND ');

    const count = await pool.query(`SELECT COUNT(*)::int AS total FROM sales s WHERE ${whereSql}`, params);
    const total = count.rows[0].total;

    const listParams = [...params, limit, (page - 1) * limit];
    const list = await pool.query(
      `SELECT s.*,
              (SELECT name FROM customers WHERE id = s.customer_id) AS customer_name,
              (SELECT COALESCE(SUM(quantity), 0)::int FROM sale_items WHERE sale_id = s.id) AS item_count,
              (SELECT STRING_AGG(DISTINCT method, ', ') FROM payments WHERE sale_id = s.id) AS methods
       FROM sales s
       WHERE ${whereSql}
       ORDER BY s.created_at DESC, s.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    res.json({ data: list.rows, page, limit, total, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/sales/:id  (full sale, used for receipts)
router.get('/:id', async (req, res) => {
  try {
    const sale = await fetchSale(pool, req.params.id);
    if (!sale) return res.status(404).json({ error: 'Sale not found' });
    res.json(sale);
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/sales/:id/refunds
// body: { items: [{ sale_item_id, quantity, restock }], method, reason }
router.post('/:id/refunds', async (req, res) => {
  const saleId = Number(req.params.id);
  const { items, method = 'cash', reason } = req.body;
  let client;
  try {
    if (!Number.isInteger(saleId)) throw new HttpError(400, 'Invalid sale id');
    if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Choose at least one item to return');
    if (!METHODS.includes(method)) throw new HttpError(400, `Refund method must be one of: ${METHODS.join(', ')}`);

    // Merge duplicates and validate
    const wanted = new Map();
    for (const it of items) {
      const id = Number(it.sale_item_id);
      const qty = Number(it.quantity);
      if (!Number.isInteger(id) || !Number.isInteger(qty) || qty <= 0) {
        throw new HttpError(400, 'Each item needs a valid sale_item_id and a whole-number quantity above 0');
      }
      const prev = wanted.get(id);
      wanted.set(id, { qty: (prev ? prev.qty : 0) + qty, restock: it.restock !== false });
    }

    client = await pool.connect();
    await client.query('BEGIN');

    // Lock the sale and its lines so two refunds cannot return the same units twice
    const saleRow = await client.query('SELECT id FROM sales WHERE id = $1 FOR UPDATE', [saleId]);
    if (saleRow.rowCount === 0) throw new HttpError(404, 'Sale not found');

    const ids = [...wanted.keys()];
    const found = await client.query(
      'SELECT * FROM sale_items WHERE sale_id = $1 AND id = ANY($2::int[]) ORDER BY id FOR UPDATE',
      [saleId, ids]
    );
    if (found.rowCount !== ids.length) throw new HttpError(400, 'One or more items do not belong to this sale');

    // Work out how much to give back (discount and tax are returned proportionally)
    let totalCents = 0;
    const lines = [];
    for (const si of found.rows) {
      const w = wanted.get(si.id);
      const remaining = si.quantity - si.returned_quantity;
      if (w.qty > remaining) {
        throw new HttpError(400, `Cannot return ${w.qty} x ${si.product_name} (only ${remaining} left to return)`);
      }
      const lineTotal = toCents(si.line_total);
      const amount =
        w.qty === remaining
          ? Math.max(0, lineTotal - toCents(si.refunded_amount)) // last units get the exact remainder
          : Math.round((lineTotal * w.qty) / si.quantity);
      lines.push({ si, qty: w.qty, restock: w.restock, amount });
      totalCents += amount;
    }

    const note = String(reason || '').trim() || null;
    const refund = await client.query(
      'INSERT INTO refunds (sale_id, total_refund, method, reason) VALUES ($1,$2,$3,$4) RETURNING id',
      [saleId, totalCents / 100, method, note]
    );
    const refundId = refund.rows[0].id;

    for (const l of lines) {
      await client.query(
        `INSERT INTO refund_items (refund_id, sale_item_id, product_id, quantity, amount, restocked)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [refundId, l.si.id, l.si.product_id, l.qty, l.amount / 100, l.restock && !!l.si.product_id]
      );
      await client.query(
        `UPDATE sale_items
         SET returned_quantity = returned_quantity + $1, refunded_amount = refunded_amount + $2
         WHERE id = $3`,
        [l.qty, l.amount / 100, l.si.id]
      );

      if (l.restock && l.si.product_id) {
        const updated = await client.query(
          'UPDATE products SET stock_quantity = stock_quantity + $1, updated_at = NOW() WHERE id = $2 RETURNING stock_quantity',
          [l.qty, l.si.product_id]
        );
        await client.query(
          `INSERT INTO stock_movements
            (product_id, movement_type, quantity_change, stock_after, reference_type, reference_id)
           VALUES ($1, 'refund_return', $2, $3, 'refund', $4)`,
          [l.si.product_id, l.qty, updated.rows[0].stock_quantity, refundId]
        );
      }
    }

    const left = await client.query(
      'SELECT COALESCE(SUM(quantity - returned_quantity), 0)::int AS remaining FROM sale_items WHERE sale_id = $1',
      [saleId]
    );
    const status = left.rows[0].remaining === 0 ? 'refunded' : 'partially_refunded';
    await client.query('UPDATE sales SET status = $1 WHERE id = $2', [status, saleId]);

    await client.query('COMMIT');
    res.status(201).json(await fetchSale(client, saleId));
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    handleError(res, err);
  } finally {
    if (client) client.release();
  }
});

module.exports = router;