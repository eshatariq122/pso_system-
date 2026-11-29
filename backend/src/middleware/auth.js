require('dotenv').config();
const jwt = require('jsonwebtoken');
const pool = require('../db');

const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 16) {
  throw new Error('JWT_SECRET is missing or too short. Add a long random JWT_SECRET to backend/.env');
}

const TOKEN_HOURS = 12;

function signToken(userId, sessionId) {
  return jwt.sign({ uid: userId, sid: sessionId }, SECRET, { expiresIn: `${TOKEN_HOURS}h` });
}

// Every request must carry a valid token that belongs to a live session of an active user
async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Please log in' });

    let payload;
    try {
      payload = jwt.verify(token, SECRET);
    } catch {
      return res.status(401).json({ error: 'Your session has expired. Please log in again.' });
    }

    const result = await pool.query(
      `SELECT u.id, u.username, u.full_name, u.role, u.is_active, s.ended_at
       FROM user_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = $1 AND s.user_id = $2`,
      [payload.sid, payload.uid]
    );
    const row = result.rows[0];
    if (!row || row.ended_at || !row.is_active) {
      return res.status(401).json({ error: 'Your session has ended. Please log in again.' });
    }

    req.user = {
      id: row.id,
      username: row.username,
      full_name: row.full_name,
      role: row.role,
      sessionId: payload.sid,
    };

    // remember when the person was last active (at most once a minute)
    pool
      .query(
        `UPDATE user_sessions SET last_seen_at = NOW()
         WHERE id = $1 AND last_seen_at < NOW() - INTERVAL '1 minute'`,
        [payload.sid]
      )
      .catch(() => {});

    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { requireAuth, signToken, TOKEN_HOURS };