require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./db');
const categoryRoutes = require('./routes/categories');
const productRoutes = require('./routes/products');
const saleRoutes = require('./routes/sales');
const stockRoutes = require('./routes/stock');

const app = express();
app.use(cors());
app.use(express.json());

// Is the server alive?
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Can the server reach the database?
app.get('/api/db-check', async (req, res) => {
  try {
    const result = await pool.query('SELECT COUNT(*)::int AS products FROM products');
    res.json({ status: 'connected', products: result.rows[0].products });
  } catch (err) {
    console.error(err);
    res.status(500).json({ status: 'error', message: err.message });
  }
});
app.use('/api/categories', categoryRoutes);
app.use('/api/products', productRoutes);
app.use('/api/sales', saleRoutes);
app.use('/api/stock', stockRoutes);
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});