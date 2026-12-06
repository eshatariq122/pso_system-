const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

// reads and checks the fields of an expense. Returns { error } or the cleaned values.
function readExpense(body) {
  const date = body.expense_date;
  const category = String(body.category || '').trim();
  const description = String(body.description || '').trim() || null;
  const amount = Number(body.amount);

  if (!isDate(date) || Number.isNaN(new Date(`${date}T00:00:00`).getTime())) return { error: 'Choose a valid date' };
  if (!category) return { error: 'Choose a category' };
  if (category.length > 60) return { error: 'The category name is too long' };
  if (!(amount > 0)) return { error: 'The amount must be above 0' };
  return { date, category, description, amount };
}

// GET /api/expenses/summary?from=&to=   (totals by category)
router.get('/summary', async (req, res) => {
  try {
    const where = ['TRUE'];
    const params = [];
    if (isDate(req.query.from)) {
      params.push(req.query.from);
      where.push(`expense_date >= $${params.length}::date`);
    }
    if (isDate(req.query.to)) {
      params.push(req.query.to);
      where.push(`expense_date <= $${params.length}::date`);
    }
    const result = await pool.query(
      `SELECT category, COUNT(*)::int AS count, COALESCE(SUM(amount), 0) AS total
       FROM expenses WHERE ${where.join(' AND ')}
       GROUP BY category ORDER BY total DESC, category`,
      params
    );
    const total = result.rows.reduce((n, r) => n + Math.round(Number(r.total) * 100), 0) / 100;
    res.json({ total: total.toFixed(2), by_category: result.rows });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/expenses?from=&to=&category=&page=1&limit=15
router.get('/', async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 15, 1), 100);
    const where = ['TRUE'];
    const params = [];
    if (isDate(req.query.from)) {
      params.push(req.query.from);
      where.push(`e.expense_date >= $${params.length}::date`);
    }
    if (isDate(req.query.to)) {
      params.push(req.query.to);
      where.push(`e.expense_date <= $${params.length}::date`);
    }
    if (req.query.category) {
      params.push(String(req.query.category));
      where.push(`e.category = $${params.length}`);
    }
    const whereSql = where.join(' AND ');

    const count = await pool.query(`SELECT COUNT(*)::int AS total FROM expenses e WHERE ${whereSql}`, params);
    const total = count.rows[0].total;

    const listParams = [...params, limit, (page - 1) * limit];
    const list = await pool.query(
      `SELECT e.id, e.expense_date, e.category, e.description, e.amount, e.created_at, u.full_name AS added_by
       FROM expenses e LEFT JOIN users u ON u.id = e.created_by
       WHERE ${whereSql}
       ORDER BY e.expense_date DESC, e.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );
    res.json({ data: list.rows, page, limit, total, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/expenses   body: { expense_date, category, description, amount }
router.post('/', async (req, res) => {
  try {
    const e = readExpense(req.body);
    if (e.error) return res.status(400).json({ error: e.error });
    const result = await pool.query(
      `INSERT INTO expenses (expense_date, category, description, amount, created_by)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [e.date, e.category, e.description, e.amount, req.user.id]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    handleError(res, err);
  }
});

// PUT /api/expenses/:id
router.put('/:id', async (req, res) => {
  try {
    const e = readExpense(req.body);
    if (e.error) return res.status(400).json({ error: e.error });
    const result = await pool.query(
      `UPDATE expenses SET expense_date = $1, category = $2, description = $3, amount = $4
       WHERE id = $5 RETURNING *`,
      [e.date, e.category, e.description, e.amount, req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Expense not found' });
    res.json(result.rows[0]);
  } catch (err) {
    handleError(res, err);
  }
});

// DELETE /api/expenses/:id
router.delete('/:id', async (req, res) => {
  try {
    const result = await pool.query('DELETE FROM expenses WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'Expense not found' });
    res.json({ message: 'Expense deleted' });
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;