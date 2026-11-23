const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

const EDITABLE_FIELDS = [
  'brand_name', 'generic_name', 'manufacturer', 'pack_size', 'category_id',
  'barcode', 'mrp', 'selling_price', 'cost_price', 'tax_rate', 'min_stock_level', 'requires_prescription',
];

// GET /api/products?search=para&category_id=3&low_stock=true&page=1&limit=20
router.get('/', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim();
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);

    const where = ['p.is_active = TRUE'];
    const params = [];

    if (search) {
      params.push(`%${search}%`);
      const n = params.length;
      where.push(`(p.brand_name ILIKE $${n} OR p.generic_name ILIKE $${n}
                   OR p.sku ILIKE $${n} OR p.barcode ILIKE $${n})`);
    }
    if (req.query.category_id) {
      params.push(parseInt(req.query.category_id));
      where.push(`p.category_id = $${params.length}`);
    }
    if (req.query.low_stock === 'true') {
      where.push('p.stock_quantity <= p.min_stock_level');
    }

    const whereSql = where.join(' AND ');

    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total FROM products p WHERE ${whereSql}`,
      params
    );
    const total = countResult.rows[0].total;

    const listParams = [...params, limit, (page - 1) * limit];
    const listResult = await pool.query(
      `SELECT p.*, c.name AS category_name
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${whereSql}
       ORDER BY p.brand_name
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    res.json({
      data: listResult.rows,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/products/barcode/:code   (must stay ABOVE /:id)
router.get('/barcode/:code', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.*, c.name AS category_name
       FROM products p LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.barcode = $1 AND p.is_active = TRUE`,
      [req.params.code]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'No product with this barcode' });
    res.json(result.rows[0]);
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/products/:id
router.get('/:id', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.*, c.name AS category_name
       FROM products p LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.id = $1 AND p.is_active = TRUE`,
      [req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Product not found' });
    res.json(result.rows[0]);
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/products
router.post('/', async (req, res) => {
  const b = req.body;
  const brandName = (b.brand_name || '').trim();
  if (!brandName) return res.status(400).json({ error: 'brand_name is required' });
  if (b.selling_price === undefined || b.selling_price === '') {
    return res.status(400).json({ error: 'selling_price is required' });
  }
  const clean = (v) => (v === undefined || v === '' ? null : v);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO products
        (brand_name, generic_name, manufacturer, pack_size, category_id, barcode,
         mrp, selling_price, cost_price, tax_rate, stock_quantity, min_stock_level,
         requires_prescription)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,
               COALESCE($10, 0), COALESCE($11, 0), COALESCE($12, 10), COALESCE($13, FALSE))
       RETURNING *`,
      [
        brandName, clean(b.generic_name), clean(b.manufacturer), clean(b.pack_size),
        clean(b.category_id), clean(b.barcode), clean(b.mrp), b.selling_price,
        clean(b.cost_price), clean(b.tax_rate), clean(b.stock_quantity),
        clean(b.min_stock_level), clean(b.requires_prescription),
      ]
    );
    const product = result.rows[0];

    // Record the starting stock in the movement history
    if (product.stock_quantity > 0) {
      await client.query(
        `INSERT INTO stock_movements
          (product_id, movement_type, quantity_change, stock_after, reason, reference_type)
         VALUES ($1, 'opening', $2, $2, 'Initial stock when product was added', 'adjustment')`,
        [product.id, product.stock_quantity]
      );
    }

    await client.query('COMMIT');
    res.status(201).json(product);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    handleError(res, err);
  } finally {
    client.release();
  }
});

// PUT /api/products/:id   (send only the fields you want to change)
router.put('/:id', async (req, res) => {
  const sets = [];
  const params = [];

  for (const field of EDITABLE_FIELDS) {
    if (req.body[field] !== undefined) {
      params.push(req.body[field] === '' ? null : req.body[field]);
      sets.push(`${field} = $${params.length}`);
    }
  }
  if (sets.length === 0) return res.status(400).json({ error: 'No fields to update' });

  sets.push('updated_at = NOW()');
  params.push(req.params.id);

  try {
    const result = await pool.query(
      `UPDATE products SET ${sets.join(', ')}
       WHERE id = $${params.length} AND is_active = TRUE
       RETURNING *`,
      params
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Product not found' });
    res.json(result.rows[0]);
  } catch (err) {
    handleError(res, err);
  }
});

// DELETE /api/products/:id   (soft delete: hidden, not erased)
router.delete('/:id', async (req, res) => {
  try {
    const result = await pool.query(
      `UPDATE products SET is_active = FALSE, updated_at = NOW()
       WHERE id = $1 AND is_active = TRUE RETURNING id`,
      [req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Product not found' });
    res.json({ message: 'Product deleted' });
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;