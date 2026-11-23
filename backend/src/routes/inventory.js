const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

// GET /api/inventory/valuation
router.get('/valuation', async (req, res) => {
  try {
    const totals = await pool.query(
      `SELECT
         COALESCE(SUM(stock_quantity), 0)::int AS total_units,
         COUNT(*) FILTER (WHERE stock_quantity > 0)::int AS products_in_stock,
         COUNT(*) FILTER (WHERE stock_quantity > 0 AND cost_price IS NULL)::int AS missing_cost,
         COALESCE(SUM(stock_quantity * cost_price), 0) AS cost_value,
         COALESCE(SUM(stock_quantity * selling_price), 0) AS retail_value,
         COALESCE(SUM(stock_quantity * selling_price) FILTER (WHERE cost_price IS NOT NULL), 0) AS retail_value_with_cost
       FROM products
       WHERE is_active = TRUE AND stock_quantity > 0`
    );

        // every category with stock, biggest first (the screen shows the top N and groups the rest)
    const allCategories = await pool.query(
      `SELECT COALESCE(c.name, 'Uncategorized') AS name,
              COUNT(*)::int AS products,
              COALESCE(SUM(p.stock_quantity), 0)::int AS units,
              COALESCE(SUM(p.stock_quantity * p.cost_price), 0) AS cost_value,
              COALESCE(SUM(p.stock_quantity * p.selling_price), 0) AS retail_value
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.is_active = TRUE AND p.stock_quantity > 0
       GROUP BY 1
       ORDER BY retail_value DESC`
    );
    const topN = Math.min(Math.max(parseInt(req.query.categories) || 10, 1), 2000);
    const shown = allCategories.rows.slice(0, topN);
    const rest = allCategories.rows.slice(topN);
    const sum = (key) => rest.reduce((n, c) => n + Number(c[key]), 0);
    const otherCategories = rest.length
      ? {
          name: `All other (${rest.length} categories)`,
          products: sum('products'),
          units: sum('units'),
          cost_value: sum('cost_value').toFixed(2),
          retail_value: sum('retail_value').toFixed(2),
        }
      : null;

    const t = totals.rows[0];
    const costBasisRetail = Number(t.retail_value_with_cost);
    const profit = costBasisRetail - Number(t.cost_value);

    res.json({
      total_units: t.total_units,
      products_in_stock: t.products_in_stock,
      missing_cost: t.missing_cost,
      cost_value: t.cost_value,
      retail_value: t.retail_value,
      // profit and margin only compare products that have a cost price
      potential_profit: profit.toFixed(2),
      margin_percent: costBasisRetail > 0 ? Number(((profit / costBasisRetail) * 100).toFixed(1)) : null,
      by_category: shown,
      other_categories: otherCategories,
      category_count: allCategories.rows.length,
    });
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