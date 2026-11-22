const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

const METHODS = ['cash', 'card', 'bank_transfer', 'wallet'];
const toCents = (v) => Math.round(Number(v) * 100);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Loads one sale with its items and payments (used for receipts)
async function fetchSale(db, id) {
  const sale = await db.query('SELECT * FROM sales WHERE id = $1', [id]);
  if (sale.rowCount === 0) return null;
  const items = await db.query('SELECT * FROM sale_items WHERE sale_id = $1 ORDER BY id', [id]);
  const payments = await db.query('SELECT * FROM payments WHERE sale_id = $1 ORDER BY id', [id]);
  return { ...sale.rows[0], items: items.rows, payments: payments.rows };
}

// POST /api/sales  (checkout)
router.post('/', async (req, res) => {
  const { items, discount, payments, note } = req.body;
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

    // Prices come from the database, never from the browser
    let subtotal = 0;
    const lines = [];
    for (const p of found.rows) {
      const qty = qtyById.get(p.id);
      if (!p.is_active) throw new HttpError(400, `${p.brand_name} is no longer available`);
      if (p.stock_quantity < qty) {
        throw new HttpError(400, `Not enough stock for ${p.brand_name} (available: ${p.stock_quantity})`);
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
    const saleResult = await client.query(
      `INSERT INTO sales
        (subtotal, discount_type, discount_value, discount_amount, tax_amount,
         total, amount_paid, change_given, note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [
        subtotal / 100, discountType, discountValue, discountCents / 100, taxCents / 100,
        totalCents / 100, paidCents / 100, changeCents / 100, note || null,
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
      await client.query(
        'UPDATE products SET stock_quantity = stock_quantity - $1, updated_at = NOW() WHERE id = $2',
        [l.qty, l.p.id]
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

module.exports = router;