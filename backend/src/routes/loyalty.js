const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

// GET /api/loyalty/settings
router.get('/settings', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM loyalty_settings WHERE id = 1');
    res.json(result.rows[0]);
  } catch (err) {
    handleError(res, err);
  }
});

// PUT /api/loyalty/settings
router.put('/settings', async (req, res) => {
  try {
    const b = req.body;
    const spend = Number(b.spend_per_point);
    const rs = Number(b.rs_per_point);
    const min = Number(b.min_redeem_points);
    const mult = Number(b.vip_multiplier);

    if (!(spend > 0)) return res.status(400).json({ error: 'Spend per point must be above 0' });
    if (!(rs > 0)) return res.status(400).json({ error: 'Point value must be above 0' });
    if (!Number.isInteger(min) || min < 0) return res.status(400).json({ error: 'Minimum points must be a whole number' });
    if (!(mult >= 1 && mult <= 10)) return res.status(400).json({ error: 'VIP multiplier must be between 1 and 10' });

    const result = await pool.query(
      `UPDATE loyalty_settings
       SET enabled = $1, spend_per_point = $2, rs_per_point = $3, min_redeem_points = $4, vip_multiplier = $5
       WHERE id = 1 RETURNING *`,
      [b.enabled !== false, spend, rs, min, mult]
    );
    res.json(result.rows[0]);
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;