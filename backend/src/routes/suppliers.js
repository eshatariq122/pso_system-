const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

const FIELDS = ['name', 'contact_person', 'phone', 'email', 'address', 'notes'];

const clean = (v) => {
  const s = String(v ?? '').trim();
  return s === '' ? null : s;
};

function handleSupplierError(res, err) {
  if (err.code === '23505') return res.status(409).json({ error: 'A supplier with this name already exists' });
  return handleError(res, err);
}

// GET /api/suppliers?search=
router.get('/', async (req, res) => {
  try {
    const params = [];
    const where = ['s.is_active = TRUE'];
    if (req.query.search) {
      params.push(`%${String(req.query.search).trim()}%`);
      where.push(`(s.name ILIKE $1 OR s.contact_person ILIKE $1 OR s.phone ILIKE $1)`);
    }
    const result = await pool.query(
      `SELECT s.*,
              (SELECT COUNT(*)::int FROM purchase_orders po WHERE po.supplier_id = s.id) AS order_count
       FROM suppliers s
       WHERE ${where.join(' AND ')}
       ORDER BY s.name`,
      params
    );
    res.json(result.rows);
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/suppliers
router.post('/', async (req, res) => {
  const name = clean(req.body.name);
  if (!name) return res.status(400).json({ error: 'name is required' });
  try {
    const result = await pool.query(
      `INSERT INTO suppliers (name, contact_person, phone, email, address, notes)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [
        name, clean(req.body.contact_person), clean(req.body.phone),
        clean(req.body.email), clean(req.body.address), clean(req.body.notes),
      ]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    handleSupplierError(res, err);
  }
});

// PUT /api/suppliers/:id
router.put('/:id', async (req, res) => {
  const sets = [];
  const params = [];
  for (const f of FIELDS) {
    if (req.body[f] !== undefined) {
      const v = clean(req.body[f]);
      if (f === 'name' && !v) return res.status(400).json({ error: 'name cannot be empty' });
      params.push(v);
      sets.push(`${f} = $${params.length}`);
    }
  }
  if (sets.length === 0) return res.status(400).json({ error: 'No fields to update' });
  params.push(req.params.id);
  try {
    const result = await pool.query(
      `UPDATE suppliers SET ${sets.join(', ')} WHERE id = $${params.length} AND is_active = TRUE RETURNING *`,
      params
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Supplier not found' });
    res.json(result.rows[0]);
  } catch (err) {
    handleSupplierError(res, err);
  }
});

// DELETE /api/suppliers/:id  (hidden, not erased, so old purchase orders keep their supplier)
router.delete('/:id', async (req, res) => {
  try {
    const result = await pool.query(
      'UPDATE suppliers SET is_active = FALSE WHERE id = $1 AND is_active = TRUE RETURNING id',
      [req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Supplier not found' });
    res.json({ message: 'Supplier deleted' });
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;