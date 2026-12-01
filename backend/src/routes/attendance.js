const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

// the start of a day, and the start of the next day (in the server's own time zone)
const dayStart = (str) => new Date(`${str}T00:00:00`);
const nextDay = (str) => {
  const d = dayStart(str);
  d.setDate(d.getDate() + 1);
  return d;
};

// hours between clock-in and clock-out (or now, if still clocked in)
const hoursOf = (clockIn, clockOut) =>
  Math.max(0, ((clockOut ? new Date(clockOut) : new Date()) - new Date(clockIn)) / 3600000);
const round2 = (n) => Number(n.toFixed(2));
const dayKey = (d) => new Date(d).toLocaleDateString('en-CA');

// GET /api/attendance/status  (am I clocked in right now?)
router.get('/status', async (req, res) => {
  try {
    const open = await pool.query(
      'SELECT id, clock_in FROM attendance WHERE user_id = $1 AND clock_out IS NULL',
      [req.user.id]
    );
    const shift = await pool.query("SELECT id FROM shifts WHERE user_id = $1 AND status = 'open'", [req.user.id]);
    res.json({
      clocked_in: open.rowCount > 0,
      since: open.rowCount ? open.rows[0].clock_in : null,
      has_open_shift: shift.rowCount > 0,
    });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/attendance/clock-in
router.post('/clock-in', async (req, res) => {
  try {
    const result = await pool.query(
      `INSERT INTO attendance (user_id)
       SELECT $1::int WHERE NOT EXISTS (SELECT 1 FROM attendance WHERE user_id = $1::int AND clock_out IS NULL)
       RETURNING id, clock_in`,
      [req.user.id]
    );
    if (result.rowCount === 0) return res.status(409).json({ error: 'You are already clocked in' });
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'You are already clocked in' });
    handleError(res, err);
  }
});

// POST /api/attendance/clock-out
router.post('/clock-out', async (req, res) => {
  try {
    const shift = await pool.query("SELECT id FROM shifts WHERE user_id = $1 AND status = 'open'", [req.user.id]);
    if (shift.rowCount > 0) {
      return res.status(400).json({ error: 'Please close your shift (count your cash) before clocking out' });
    }
    const result = await pool.query(
      'UPDATE attendance SET clock_out = NOW() WHERE user_id = $1 AND clock_out IS NULL RETURNING id, clock_in, clock_out',
      [req.user.id]
    );
    if (result.rowCount === 0) return res.status(400).json({ error: 'You are not clocked in' });
    res.json(result.rows[0]);
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/attendance/summary?from=&to=   (admin: hours per person)
router.get('/summary', async (req, res) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'You do not have permission to do that' });

    const where = ['TRUE'];
    const params = [];
    if (isDate(req.query.from)) {
      params.push(dayStart(req.query.from));
      where.push(`clock_in >= $${params.length}`);
    }
    if (isDate(req.query.to)) {
      params.push(nextDay(req.query.to));
      where.push(`clock_in < $${params.length}`);
    }

    const users = await pool.query('SELECT id, full_name, role FROM users WHERE is_active = TRUE ORDER BY full_name');
    const records = await pool.query(
      `SELECT user_id, clock_in, clock_out FROM attendance WHERE ${where.join(' AND ')}`,
      params
    );

    const stats = new Map(users.rows.map((u) => [u.id, { records: 0, days: new Set(), hours: 0 }]));
    for (const r of records.rows) {
      const st = stats.get(r.user_id);
      if (!st) continue;
      st.records += 1;
      st.days.add(dayKey(r.clock_in));
      st.hours += hoursOf(r.clock_in, r.clock_out);
    }

    res.json(
      users.rows.map((u) => {
        const st = stats.get(u.id);
        return {
          id: u.id,
          full_name: u.full_name,
          role: u.role,
          records: st.records,
          days_worked: st.days.size,
          total_hours: round2(st.hours),
        };
      })
    );
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/attendance?user_id=&from=&to=&page=1&limit=20   (cashiers only ever see their own)
router.get('/', async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 20, 1), 100);
    const where = ['TRUE'];
    const params = [];

    if (req.user.role === 'admin') {
      if (req.query.user_id) {
        params.push(parseInt(req.query.user_id));
        where.push(`a.user_id = $${params.length}`);
      }
    } else {
      params.push(req.user.id);
      where.push(`a.user_id = $${params.length}`);
    }
    if (isDate(req.query.from)) {
      params.push(dayStart(req.query.from));
      where.push(`a.clock_in >= $${params.length}`);
    }
    if (isDate(req.query.to)) {
      params.push(nextDay(req.query.to));
      where.push(`a.clock_in < $${params.length}`);
    }
    const whereSql = where.join(' AND ');

    const count = await pool.query(`SELECT COUNT(*)::int AS total FROM attendance a WHERE ${whereSql}`, params);
    const total = count.rows[0].total;

    const listParams = [...params, limit, (page - 1) * limit];
    const list = await pool.query(
      `SELECT a.id, a.user_id, u.full_name, a.clock_in, a.clock_out, a.note
       FROM attendance a JOIN users u ON u.id = a.user_id
       WHERE ${whereSql}
       ORDER BY a.clock_in DESC, a.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    res.json({
      data: list.rows.map((r) => ({ ...r, hours: round2(hoursOf(r.clock_in, r.clock_out)) })),
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/attendance/:id/clock-out   body: { clock_out?: ISO time }   (admin: fix a forgotten clock-out)
router.post('/:id/clock-out', async (req, res) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'You do not have permission to do that' });

    const found = await pool.query('SELECT id, clock_in, clock_out FROM attendance WHERE id = $1', [req.params.id]);
    if (found.rowCount === 0) return res.status(404).json({ error: 'Record not found' });
    if (found.rows[0].clock_out) return res.status(400).json({ error: 'That record is already closed' });

    let when = new Date();
    if (req.body.clock_out) {
      when = new Date(req.body.clock_out);
      if (Number.isNaN(when.getTime())) return res.status(400).json({ error: 'That time is not valid' });
      if (when.getTime() > Date.now()) return res.status(400).json({ error: 'The time cannot be in the future' });
    }
    if (when < new Date(found.rows[0].clock_in)) {
      return res.status(400).json({ error: 'The clock-out time cannot be before they clocked in' });
    }

    const result = await pool.query(
      `UPDATE attendance SET clock_out = $1, note = 'Closed by an admin'
       WHERE id = $2 AND clock_out IS NULL RETURNING id, clock_in, clock_out`,
      [when.toISOString(), req.params.id]
    );
    res.json(result.rows[0]);
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;