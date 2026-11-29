const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');
const { TOKEN_HOURS } = require('../middleware/auth');

const router = express.Router();

// GET /api/logs/logins?user_id=&page=1&limit=15   (login and logout history)
router.get('/logins', async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 15, 1), 100);
    const where = ['TRUE'];
    const params = [];
    if (req.query.user_id) {
      params.push(parseInt(req.query.user_id));
      where.push(`s.user_id = $${params.length}`);
    }
    const whereSql = where.join(' AND ');

    const count = await pool.query(`SELECT COUNT(*)::int AS total FROM user_sessions s WHERE ${whereSql}`, params);
    const total = count.rows[0].total;

    const listParams = [...params, limit, (page - 1) * limit];
    const list = await pool.query(
      `SELECT s.id, s.user_id, u.username, u.full_name, s.ip, s.user_agent,
              s.created_at AS logged_in_at, s.ended_at AS logged_out_at, s.end_reason, s.last_seen_at,
              CASE WHEN s.ended_at IS NOT NULL THEN 'ended'
                   WHEN s.created_at < NOW() - INTERVAL '${TOKEN_HOURS} hours' THEN 'expired'
                   ELSE 'active' END AS status
       FROM user_sessions s JOIN users u ON u.id = s.user_id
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

// GET /api/logs/activity?user_id=&search=&from=&to=&page=1&limit=20   (who did what)
router.get('/activity', async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    const where = ['TRUE'];
    const params = [];
    if (req.query.user_id) {
      params.push(parseInt(req.query.user_id));
      where.push(`a.user_id = $${params.length}`);
    }
    if (req.query.search) {
      params.push(`%${String(req.query.search).trim()}%`);
      where.push(`a.action ILIKE $${params.length}`);
    }
    if (req.query.from) {
      params.push(req.query.from);
      where.push(`a.created_at >= $${params.length}::date`);
    }
    if (req.query.to) {
      params.push(req.query.to);
      where.push(`a.created_at < ($${params.length}::date + 1)`);
    }
    const whereSql = where.join(' AND ');
    const fromSql = 'FROM activity_logs a LEFT JOIN users u ON u.id = a.user_id';

    const count = await pool.query(`SELECT COUNT(*)::int AS total ${fromSql} WHERE ${whereSql}`, params);
    const total = count.rows[0].total;

    const listParams = [...params, limit, (page - 1) * limit];
    const list = await pool.query(
      `SELECT a.id, a.user_id, u.username, u.full_name, a.action, a.ip, a.created_at
       ${fromSql}
       WHERE ${whereSql}
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );
    res.json({ data: list.rows, page, limit, total, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;