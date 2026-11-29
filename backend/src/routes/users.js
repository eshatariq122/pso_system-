const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;
const COLUMNS = 'id, username, full_name, role, is_active, created_at, last_login_at';

async function otherActiveAdmins(excludeId) {
  const r = await pool.query(
    "SELECT COUNT(*)::int AS n FROM users WHERE role = 'admin' AND is_active = TRUE AND id <> $1",
    [excludeId]
  );
  return r.rows[0].n;
}

// GET /api/users
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(`SELECT ${COLUMNS} FROM users ORDER BY is_active DESC, role, full_name`);
    res.json(result.rows);
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/users   body: { username, full_name, password, role }
router.post('/', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim().toLowerCase();
    const fullName = String(req.body.full_name || '').trim();
    const password = String(req.body.password || '');
    const role = req.body.role === 'admin' ? 'admin' : 'cashier';

    if (!USERNAME_RE.test(username)) {
      return res.status(400).json({ error: 'Username must be 3-40 characters: letters, numbers, dot, dash or underscore' });
    }
    if (!fullName) return res.status(400).json({ error: 'Full name is required' });
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });

    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO users (username, full_name, password_hash, role)
       VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
      [username, fullName, hash, role]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'That username is already taken' });
    handleError(res, err);
  }
});

// PUT /api/users/:id   body: { full_name, role, is_active }
router.put('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const target = await pool.query('SELECT id, role, is_active FROM users WHERE id = $1', [id]);
    if (target.rowCount === 0) return res.status(404).json({ error: 'User not found' });
    const current = target.rows[0];

    const sets = [];
    const params = [];
    let newRole = current.role;
    let newActive = current.is_active;

    if (req.body.full_name !== undefined) {
      const name = String(req.body.full_name).trim();
      if (!name) return res.status(400).json({ error: 'Full name cannot be empty' });
      params.push(name);
      sets.push(`full_name = $${params.length}`);
    }
    if (req.body.role !== undefined) {
      if (!['admin', 'cashier'].includes(req.body.role)) return res.status(400).json({ error: 'Role must be admin or cashier' });
      newRole = req.body.role;
      params.push(newRole);
      sets.push(`role = $${params.length}`);
    }
    if (req.body.is_active !== undefined) {
      newActive = req.body.is_active === true;
      params.push(newActive);
      sets.push(`is_active = $${params.length}`);
    }
    if (sets.length === 0) return res.status(400).json({ error: 'Nothing to change' });

    const losingAdmin = current.role === 'admin' && current.is_active && (newRole !== 'admin' || !newActive);
    if (id === req.user.id && (newRole !== current.role || newActive !== current.is_active)) {
      return res.status(400).json({ error: 'You cannot change your own role or turn off your own account' });
    }
    if (losingAdmin && (await otherActiveAdmins(id)) === 0) {
      return res.status(400).json({ error: 'There must always be at least one active admin' });
    }

    params.push(id);
    const result = await pool.query(
      `UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING ${COLUMNS}`,
      params
    );

    // a turned-off account is signed out immediately
    if (!newActive) {
      await pool.query(
        `UPDATE user_sessions SET ended_at = NOW(), end_reason = 'deactivated'
         WHERE user_id = $1 AND ended_at IS NULL`,
        [id]
      );
    }
    res.json(result.rows[0]);
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/users/:id/reset-password   body: { password }
router.post('/:id/reset-password', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const password = String(req.body.password || '');
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });

    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2 RETURNING id', [hash, id]);
    if (result.rowCount === 0) return res.status(404).json({ error: 'User not found' });

    await pool.query(
      `UPDATE user_sessions SET ended_at = NOW(), end_reason = 'password_reset'
       WHERE user_id = $1 AND ended_at IS NULL`,
      [id]
    );
    res.json({ message: 'Password reset. They have been signed out everywhere.' });
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;