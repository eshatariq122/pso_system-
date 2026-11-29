const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { handleError } = require('../utils/errors');
const { requireAuth, signToken } = require('../middleware/auth');
const { logActivity } = require('../middleware/permissions');

const router = express.Router();

const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10); // so unknown usernames take as long as real ones

// Slow down guessing: 5 wrong passwords for one username locks it for 15 minutes
const failures = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;

function recentFailures(key) {
  const now = Date.now();
  const list = (failures.get(key) || []).filter((t) => now - t < WINDOW_MS);
  failures.set(key, list);
  return list;
}

const publicUser = (u) => ({ id: u.id, username: u.username, full_name: u.full_name, role: u.role });

async function startSession(user, req) {
  const session = await pool.query(
    'INSERT INTO user_sessions (user_id, ip, user_agent) VALUES ($1, $2, $3) RETURNING id',
    [user.id, req.ip, String(req.headers['user-agent'] || '').slice(0, 300)]
  );
  await pool.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
  return signToken(user.id, session.rows[0].id);
}

// GET /api/auth/status  (is this a brand-new system with no accounts yet?)
router.get('/status', async (req, res) => {
  try {
    const result = await pool.query('SELECT COUNT(*)::int AS n FROM users');
    res.json({ setup_required: result.rows[0].n === 0 });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/auth/setup  (creates the very first admin; only works while there are no users)
router.post('/setup', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim().toLowerCase();
    const fullName = String(req.body.full_name || '').trim();
    const password = String(req.body.password || '');

    if (!USERNAME_RE.test(username)) {
      return res.status(400).json({ error: 'Username must be 3-40 characters: letters, numbers, dot, dash or underscore' });
    }
    if (!fullName) return res.status(400).json({ error: 'Full name is required' });
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });

    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO users (username, full_name, password_hash, role)
       SELECT $1, $2, $3, 'admin' WHERE NOT EXISTS (SELECT 1 FROM users)
       RETURNING id, username, full_name, role`,
      [username, fullName, hash]
    );
    if (result.rowCount === 0) return res.status(403).json({ error: 'Setup has already been done' });

    const user = result.rows[0];
    const token = await startSession(user, req);
    await logActivity(user.id, 'Created the first admin account', { ip: req.ip });
    res.status(201).json({ token, user: publicUser(user) });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!username || !password) return res.status(400).json({ error: 'Enter your username and password' });

    if (recentFailures(username).length >= MAX_FAILURES) {
      return res.status(429).json({ error: 'Too many wrong attempts. Please wait 15 minutes and try again.' });
    }

    const found = await pool.query('SELECT * FROM users WHERE LOWER(username) = $1', [username]);
    const user = found.rows[0];
    const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);

    if (!user || !ok || !user.is_active) {
      recentFailures(username).push(Date.now());
      await logActivity(user ? user.id : null, `Failed login attempt for "${username}"`, { ip: req.ip });
      return res.status(401).json({ error: 'Wrong username or password' });
    }

    failures.delete(username);
    const token = await startSession(user, req);
    await logActivity(user.id, 'Logged in', { ip: req.ip });
    res.json({ token, user: publicUser(user) });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/auth/logout
router.post('/logout', requireAuth, async (req, res) => {
  try {
    await pool.query(
      `UPDATE user_sessions SET ended_at = NOW(), end_reason = 'logout'
       WHERE id = $1 AND ended_at IS NULL`,
      [req.user.sessionId]
    );
    await logActivity(req.user.id, 'Logged out', { ip: req.ip });
    res.json({ message: 'Logged out' });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  res.json(publicUser(req.user));
});

// POST /api/auth/change-password   body: { current_password, new_password }
router.post('/change-password', requireAuth, async (req, res) => {
  try {
    const current = String(req.body.current_password || '');
    const next = String(req.body.new_password || '');
    if (next.length < 8) return res.status(400).json({ error: 'The new password must be at least 8 characters' });

    const found = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    const ok = await bcrypt.compare(current, found.rows[0].password_hash);
    if (!ok) return res.status(400).json({ error: 'Your current password is wrong' });

    const hash = await bcrypt.hash(next, 10);
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.user.id]);
    // sign out every other device
    await pool.query(
      `UPDATE user_sessions SET ended_at = NOW(), end_reason = 'password_changed'
       WHERE user_id = $1 AND id <> $2 AND ended_at IS NULL`,
      [req.user.id, req.user.sessionId]
    );
    await logActivity(req.user.id, 'Changed their password', { ip: req.ip });
    res.json({ message: 'Password changed' });
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;