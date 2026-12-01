const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');

const router = express.Router();

const clean = (v) => {
  const s = String(v ?? '').trim();
  return s === '' ? null : s;
};

function handleCustomerError(res, err) {
  if (err.code === '23505') return res.status(409).json({ error: 'A customer with this phone number already exists' });
  if (err.code === '23514') return res.status(400).json({ error: 'Discount must be between 0 and 100' });
  return handleError(res, err);
}

// Parses the membership / discount / credit limit fields. Returns { error } or the cleaned values.
function readCommon(body, { requireAll }) {
  const out = {};
  if (body.membership !== undefined || requireAll) {
    const m = body.membership === undefined || body.membership === '' ? 'regular' : body.membership;
    if (!['regular', 'vip'].includes(m)) return { error: 'Membership must be regular or vip' };
    out.membership = m;
  }
  if (body.discount_percent !== undefined || requireAll) {
    const d = body.discount_percent === undefined || body.discount_percent === '' ? 0 : Number(body.discount_percent);
    if (Number.isNaN(d) || d < 0 || d > 100) return { error: 'Discount must be between 0 and 100' };
    out.discount_percent = d;
  }
  if (body.credit_limit !== undefined || requireAll) {
    const limit = body.credit_limit === undefined || body.credit_limit === '' ? 0 : Number(body.credit_limit);
    if (Number.isNaN(limit) || limit < 0) return { error: 'Credit limit cannot be negative' };
    out.credit_limit = limit;
  }
  return out;
}

const STATS_JOINS = `
  LEFT JOIN (
    SELECT customer_id, COUNT(*) AS orders, SUM(total) AS gross, MAX(created_at) AS last_purchase
    FROM sales WHERE customer_id IS NOT NULL GROUP BY customer_id
  ) st ON st.customer_id = c.id
  LEFT JOIN (
    SELECT s.customer_id, SUM(r.total_refund) AS refunded
    FROM refunds r JOIN sales s ON s.id = r.sale_id
    WHERE s.customer_id IS NOT NULL GROUP BY s.customer_id
  ) rf ON rf.customer_id = c.id`;

const SORTS = {
  name: 'c.name ASC',
  spent: 'total_spent DESC, c.name ASC',
  recent: 'last_purchase DESC NULLS LAST, c.name ASC',
  orders: 'orders DESC, c.name ASC',
  owing: 'c.balance_due DESC, c.name ASC',
};

// GET /api/customers?search=&membership=&sort=name|spent|recent|orders|owing&owing=true&inactive_days=60&page=1&limit=15
router.get('/', async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 15, 1), 100);
    const orderBy = SORTS[req.query.sort] || SORTS.name;

    const where = ['c.is_active = TRUE'];
    const params = [];

    if (req.query.search) {
      params.push(`%${String(req.query.search).trim()}%`);
      const n = params.length;
      where.push(`(c.name ILIKE $${n} OR c.phone ILIKE $${n} OR c.customer_no ILIKE $${n})`);
    }
    if (req.query.membership === 'regular' || req.query.membership === 'vip') {
      params.push(req.query.membership);
      where.push(`c.membership = $${params.length}`);
    }
    if (req.query.owing === 'true') where.push('c.balance_due > 0');
    const inactiveDays = parseInt(req.query.inactive_days);
    if (inactiveDays > 0) {
      params.push(inactiveDays);
      where.push(`(st.last_purchase IS NULL OR st.last_purchase < NOW() - ($${params.length}::int * INTERVAL '1 day'))`);
    }
    const whereSql = where.join(' AND ');

    const count = await pool.query(
      `SELECT COUNT(*)::int AS total FROM customers c ${STATS_JOINS} WHERE ${whereSql}`,
      params
    );
    const total = count.rows[0].total;

    const listParams = [...params, limit, (page - 1) * limit];
    const list = await pool.query(
      `SELECT c.*,
              COALESCE(st.orders, 0)::int AS orders,
              COALESCE(st.gross, 0) - COALESCE(rf.refunded, 0) AS total_spent,
              st.last_purchase
       FROM customers c ${STATS_JOINS}
       WHERE ${whereSql}
       ORDER BY ${orderBy}
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    res.json({ data: list.rows, page, limit, total, totalPages: Math.ceil(total / limit) });
  } catch (err) {
    handleError(res, err);
  }
});

// GET /api/customers/:id  (profile + buying statistics)
router.get('/:id', async (req, res) => {
  try {
    const customer = await pool.query('SELECT * FROM customers WHERE id = $1 AND is_active = TRUE', [req.params.id]);
    if (customer.rowCount === 0) return res.status(404).json({ error: 'Customer not found' });

    const stats = await pool.query(
      `SELECT COUNT(*)::int AS orders,
              COALESCE(SUM(total), 0) AS gross,
              MIN(created_at) AS first_purchase,
              MAX(created_at) AS last_purchase,
              COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '30 days')::int AS orders_30d,
              COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '90 days')::int AS orders_90d
       FROM sales WHERE customer_id = $1`,
      [req.params.id]
    );
    const refunds = await pool.query(
      `SELECT COALESCE(SUM(r.total_refund), 0) AS refunded
       FROM refunds r JOIN sales s ON s.id = r.sale_id WHERE s.customer_id = $1`,
      [req.params.id]
    );

    const st = stats.rows[0];
    const spent = Number(st.gross) - Number(refunds.rows[0].refunded);
    const avgDays =
      st.orders > 1
        ? Number(((new Date(st.last_purchase) - new Date(st.first_purchase)) / 86400000 / (st.orders - 1)).toFixed(1))
        : null;

    res.json({
      ...customer.rows[0],
      stats: {
        orders: st.orders,
        total_spent: spent.toFixed(2),
        average_order: st.orders > 0 ? (spent / st.orders).toFixed(2) : '0.00',
        first_purchase: st.first_purchase,
        last_purchase: st.last_purchase,
        orders_30d: st.orders_30d,
        orders_90d: st.orders_90d,
        avg_days_between: avgDays,
      },
    });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/customers
router.post('/', async (req, res) => {
  const name = clean(req.body.name);
  if (!name) return res.status(400).json({ error: 'name is required' });
  const common = readCommon(req.body, { requireAll: true });
  if (common.error) return res.status(400).json({ error: common.error });
  try {
    const result = await pool.query(
      `INSERT INTO customers (name, phone, email, address, notes, membership, discount_percent, credit_limit)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        name, clean(req.body.phone), clean(req.body.email), clean(req.body.address),
        clean(req.body.notes), common.membership, common.discount_percent, common.credit_limit,
      ]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    handleCustomerError(res, err);
  }
});

// PUT /api/customers/:id
router.put('/:id', async (req, res) => {
  const sets = [];
  const params = [];
  for (const f of ['name', 'phone', 'email', 'address', 'notes']) {
    if (req.body[f] !== undefined) {
      const v = clean(req.body[f]);
      if (f === 'name' && !v) return res.status(400).json({ error: 'name cannot be empty' });
      params.push(v);
      sets.push(`${f} = $${params.length}`);
    }
  }
  const common = readCommon(req.body, { requireAll: false });
  if (common.error) return res.status(400).json({ error: common.error });
  for (const [k, v] of Object.entries(common)) {
    params.push(v);
    sets.push(`${k} = $${params.length}`);
  }
  if (sets.length === 0) return res.status(400).json({ error: 'No fields to update' });
  params.push(req.params.id);
  try {
    const result = await pool.query(
      `UPDATE customers SET ${sets.join(', ')} WHERE id = $${params.length} AND is_active = TRUE RETURNING *`,
      params
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Customer not found' });
    res.json(result.rows[0]);
  } catch (err) {
    handleCustomerError(res, err);
  }
});

// DELETE /api/customers/:id  (hidden, not erased, so old sales keep their customer)
router.delete('/:id', async (req, res) => {
  try {
    const owed = await pool.query('SELECT balance_due FROM customers WHERE id = $1 AND is_active = TRUE', [req.params.id]);
    if (owed.rowCount === 0) return res.status(404).json({ error: 'Customer not found' });
    if (Number(owed.rows[0].balance_due) > 0) {
      return res.status(400).json({ error: `This customer still owes Rs ${owed.rows[0].balance_due}. Collect the payment first.` });
    }
    const result = await pool.query(
      'UPDATE customers SET is_active = FALSE WHERE id = $1 AND is_active = TRUE RETURNING id',
      [req.params.id]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'Customer not found' });
    res.json({ message: 'Customer deleted' });
  } catch (err) {
    handleError(res, err);
  }
});

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// GET /api/customers/:id/loyalty?page=1&limit=8   (points balance + history)
router.get('/:id/loyalty', async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 8, 1), 50);

    const customer = await pool.query('SELECT loyalty_points FROM customers WHERE id = $1', [req.params.id]);
    if (customer.rowCount === 0) return res.status(404).json({ error: 'Customer not found' });

    const count = await pool.query(
      'SELECT COUNT(*)::int AS total FROM loyalty_transactions WHERE customer_id = $1',
      [req.params.id]
    );
    const list = await pool.query(
      `SELECT lt.*, s.invoice_no
       FROM loyalty_transactions lt
       LEFT JOIN sales s ON s.id = lt.sale_id
       WHERE lt.customer_id = $1
       ORDER BY lt.created_at DESC, lt.id DESC
       LIMIT $2 OFFSET $3`,
      [req.params.id, limit, (page - 1) * limit]
    );

    res.json({
      balance: customer.rows[0].loyalty_points,
      data: list.rows,
      page,
      limit,
      total: count.rows[0].total,
      totalPages: Math.ceil(count.rows[0].total / limit),
    });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/customers/:id/points   body: { points: 50 or -50, note }
router.post('/:id/points', async (req, res) => {
  let client;
  try {
    const points = Number(req.body.points);
    const note = String(req.body.note || '').trim();
    if (!Number.isInteger(points) || points === 0) throw new HttpError(400, 'Points must be a whole number (not 0)');
    if (!note) throw new HttpError(400, 'A reason is required');

    client = await pool.connect();
    await client.query('BEGIN');

    const row = await client.query(
      'SELECT loyalty_points FROM customers WHERE id = $1 AND is_active = TRUE FOR UPDATE',
      [req.params.id]
    );
    if (row.rowCount === 0) throw new HttpError(404, 'Customer not found');

    const balance = row.rows[0].loyalty_points + points;
    if (balance < 0) throw new HttpError(400, `Cannot remove ${-points} points: the balance is only ${row.rows[0].loyalty_points}`);

    await client.query('UPDATE customers SET loyalty_points = $1 WHERE id = $2', [balance, req.params.id]);
    await client.query(
      `INSERT INTO loyalty_transactions (customer_id, type, points, balance_after, note)
       VALUES ($1, 'adjustment', $2, $3, $4)`,
      [req.params.id, points, balance, note]
    );

    await client.query('COMMIT');
    res.status(201).json({ balance });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    handleError(res, err);
  } finally {
    if (client) client.release();
  }
});

// GET /api/customers/:id/credit?page=1&limit=8   (what they owe, unpaid invoices, account statement)
router.get('/:id/credit', async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 8, 1), 50);

    const customer = await pool.query('SELECT credit_limit, balance_due FROM customers WHERE id = $1', [req.params.id]);
    if (customer.rowCount === 0) return res.status(404).json({ error: 'Customer not found' });

    const unpaid = await pool.query(
      `SELECT id, invoice_no, created_at, credit_amount, credit_settled,
              (credit_amount - credit_settled) AS due
       FROM sales
       WHERE customer_id = $1 AND credit_amount > credit_settled
       ORDER BY created_at, id`,
      [req.params.id]
    );
    const count = await pool.query(
      'SELECT COUNT(*)::int AS total FROM credit_transactions WHERE customer_id = $1',
      [req.params.id]
    );
    const list = await pool.query(
      `SELECT ct.*, s.invoice_no
       FROM credit_transactions ct
       LEFT JOIN sales s ON s.id = ct.sale_id
       WHERE ct.customer_id = $1
       ORDER BY ct.created_at DESC, ct.id DESC
       LIMIT $2 OFFSET $3`,
      [req.params.id, limit, (page - 1) * limit]
    );

    res.json({
      balance_due: customer.rows[0].balance_due,
      credit_limit: customer.rows[0].credit_limit,
      unpaid: unpaid.rows,
      data: list.rows,
      page,
      limit,
      total: count.rows[0].total,
      totalPages: Math.ceil(count.rows[0].total / limit),
    });
  } catch (err) {
    handleError(res, err);
  }
});

// POST /api/customers/:id/payments   body: { amount, method, note }
// A customer pays back some of what they owe. It settles their oldest unpaid invoices first.
router.post('/:id/payments', async (req, res) => {
  let client;
  try {
    const cents = Math.round(Number(req.body.amount) * 100);
    const method = req.body.method || 'cash';
    const note = String(req.body.note || '').trim() || null;
    if (!Number.isInteger(cents) || cents <= 0) throw new HttpError(400, 'Enter an amount above 0');
    if (!['cash', 'card', 'bank_transfer', 'wallet'].includes(method)) {
      throw new HttpError(400, 'Payment method must be cash, card, bank_transfer or wallet');
    }

    client = await pool.connect();
    await client.query('BEGIN');

    const row = await client.query(
      'SELECT balance_due FROM customers WHERE id = $1 AND is_active = TRUE FOR UPDATE',
      [req.params.id]
    );
    if (row.rowCount === 0) throw new HttpError(404, 'Customer not found');

    const owedCents = Math.round(Number(row.rows[0].balance_due) * 100);
    if (owedCents <= 0) throw new HttpError(400, 'This customer does not owe anything');
    if (cents > owedCents) throw new HttpError(400, `This customer only owes Rs ${owedCents / 100}`);

    // settle the oldest unpaid invoices first
    const invoices = await client.query(
      `SELECT id, credit_amount, credit_settled
       FROM sales
       WHERE customer_id = $1 AND credit_amount > credit_settled
       ORDER BY created_at, id
       FOR UPDATE`,
      [req.params.id]
    );
    let left = cents;
    for (const inv of invoices.rows) {
      if (left <= 0) break;
      const dueCents = Math.round(Number(inv.credit_amount) * 100) - Math.round(Number(inv.credit_settled) * 100);
      const take = Math.min(dueCents, left);
      await client.query('UPDATE sales SET credit_settled = credit_settled + $1 WHERE id = $2', [take / 100, inv.id]);
      left -= take;
    }

    const newBalance = (owedCents - cents) / 100;
    await client.query('UPDATE customers SET balance_due = $1 WHERE id = $2', [newBalance, req.params.id]);
    await client.query(
           `INSERT INTO credit_transactions (customer_id, type, amount, balance_after, method, note, shift_id)
       VALUES ($1, 'payment', $2, $3, $4, $5, $6)`,
      [req.params.id, -cents / 100, newBalance, method, note, req.shiftId || null]
    );

    await client.query('COMMIT');
    res.status(201).json({ balance_due: newBalance.toFixed(2) });
  } catch (err) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    handleError(res, err);
  } finally {
    if (client) client.release();
  }
});

module.exports = router;