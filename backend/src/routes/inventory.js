const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');
const { getInventoryValuationReport, parseTopN } = require('../utils/reportData');

const router = express.Router();

// GET /api/inventory/valuation
// The calculations live in utils/reportData.js (shared with the Excel/PDF downloads).
router.get('/valuation', async (req, res) => {
  try {
    res.json(await getInventoryValuationReport(pool, parseTopN(req.query.categories)));
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/inventory/alerts
router.get('/alerts', async (req, res) => {
  try {
    const counts = await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE stock_quantity > 0 AND stock_quantity <= min_stock_level)::int AS low_stock,
         COUNT(*) FILTER (WHERE stock_quantity <= 0 AND selling_price > 0)::int AS out_of_stock
       FROM products
       WHERE is_active = TRUE`
    );

    const lowItems = await pool.query(
      `SELECT id, brand_name, sku, stock_quantity, min_stock_level
       FROM products
       WHERE is_active = TRUE AND stock_quantity > 0 AND stock_quantity <= min_stock_level
       ORDER BY stock_quantity ASC, brand_name
       LIMIT 8`
    );

    const expiry = await pool.query(
      `SELECT
         COALESCE(SUM(quantity_remaining) FILTER (WHERE expiry_date < CURRENT_DATE), 0)::int AS expired_units,
         COUNT(*) FILTER (WHERE expiry_date < CURRENT_DATE)::int AS expired_batches,
         COALESCE(SUM(quantity_remaining) FILTER (WHERE expiry_date >= CURRENT_DATE AND expiry_date <= CURRENT_DATE + 30), 0)::int AS soon_units,
         COUNT(*) FILTER (WHERE expiry_date >= CURRENT_DATE AND expiry_date <= CURRENT_DATE + 30)::int AS soon_batches
       FROM product_batches
       WHERE quantity_remaining > 0 AND expiry_date IS NOT NULL`
    );

    const expiryItems = await pool.query(
      `SELECT b.id, b.batch_no, b.expiry_date, b.quantity_remaining,
              p.brand_name, p.sku, (b.expiry_date - CURRENT_DATE) AS days_left
       FROM product_batches b JOIN products p ON p.id = b.product_id
       WHERE b.quantity_remaining > 0 AND b.expiry_date IS NOT NULL
         AND b.expiry_date <= CURRENT_DATE + 30
       ORDER BY b.expiry_date ASC, b.id
       LIMIT 8`
    );

    const pending = await pool.query(
      "SELECT COUNT(*)::int AS count FROM purchase_orders WHERE status = 'ordered'"
    );

    res.json({
      low_stock: { count: counts.rows[0].low_stock, items: lowItems.rows },
      out_of_stock: { count: counts.rows[0].out_of_stock },
      expiry: { ...expiry.rows[0], items: expiryItems.rows },
      pending_orders: pending.rows[0].count,
    });
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;