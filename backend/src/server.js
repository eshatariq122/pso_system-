require('dotenv').config();
const express = require('express');
const cors = require('cors');

const { requireAuth } = require('./middleware/auth');
const { authorize } = require('./middleware/permissions');

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const logRoutes = require('./routes/logs');
const categoryRoutes = require('./routes/categories');
const productRoutes = require('./routes/products');
const saleRoutes = require('./routes/sales');
const stockRoutes = require('./routes/stock');
const supplierRoutes = require('./routes/suppliers');
const purchaseOrderRoutes = require('./routes/purchase-orders');
const batchRoutes = require('./routes/batches');
const inventoryRoutes = require('./routes/inventory');
const customerRoutes = require('./routes/customers');
const loyaltyRoutes = require('./routes/loyalty');
const creditRoutes = require('./routes/credit');
const shiftRoutes = require('./routes/shifts');
const attendanceRoutes = require('./routes/attendance');
const reportRoutes = require('./routes/reports');
const exportRoutes = require('./routes/exports');

const app = express();
app.use(cors({ exposedHeaders: ['Content-Disposition'] })); // so the browser can read the download's file name
app.use(express.json());

// a request with no body is treated as an empty one
app.use((req, res, next) => {
  if (req.body === undefined) req.body = {};
  next();
});

// Public: is the server alive?
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Public: login, first-run setup (each of these protects itself where needed)
app.use('/api/auth', authRoutes);

// Everything below needs a login, and then a permission check for the person's role
app.use('/api', requireAuth, authorize);

app.use('/api/users', userRoutes);
app.use('/api/logs', logRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/products', productRoutes);
app.use('/api/sales', saleRoutes);
app.use('/api/stock', stockRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/purchase-orders', purchaseOrderRoutes);
app.use('/api/batches', batchRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/loyalty', loyaltyRoutes);
app.use('/api/credit', creditRoutes);
app.use('/api/shifts', shiftRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/reports', exportRoutes); // /api/reports/<name>/export?format=xlsx|pdf

// Any unexpected error becomes a clean JSON message
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Server error' });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});