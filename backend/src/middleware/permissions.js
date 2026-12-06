const pool = require('../db');

// ---------------------------------------------------------------------------
// WHO CAN DO WHAT
// Admins can do everything. Cashiers can only do what is listed here.
// Anything not listed is admin-only, so new features are safe by default.
// ---------------------------------------------------------------------------
const BOTH = ['admin', 'cashier'];

const RULES = [
  // [HTTP method, path (after /api), roles allowed]
  ['GET', /^\/products(\/|$)/, BOTH], // search products at the till
  ['GET', /^\/categories(\/|$)/, BOTH],
  ['POST', /^\/sales\/?$/, BOTH], // make a sale
  ['GET', /^\/sales(\/|$)/, BOTH], // see sales and receipts
  ['GET', /^\/customers(\/|$)/, BOTH], // look customers up
  ['POST', /^\/customers\/?$/, BOTH], // add a customer
  ['POST', /^\/customers\/\d+\/payments\/?$/, BOTH], // take a payment from a customer
  ['GET', /^\/loyalty\/settings\/?$/, BOTH],
  // shifts and attendance (cashiers only ever see their own; the routes enforce that)
  ['GET', /^\/shifts(\/|$)/, BOTH],
  ['POST', /^\/shifts\/open\/?$/, BOTH],
  ['POST', /^\/shifts\/\d+\/close\/?$/, BOTH],
  ['GET', /^\/attendance\/?$/, BOTH],
  ['GET', /^\/attendance\/status\/?$/, BOTH],
  ['POST', /^\/attendance\/clock-(in|out)\/?$/, BOTH],
];

// The biggest discount (%) a cashier may give on a sale. Admins have no limit.
const CASHIER_MAX_DISCOUNT_PERCENT = 20;

// Cashiers must have an open shift (till) before they can take money. Set to false to turn this off.
const REQUIRE_SHIFT_FOR_CASHIERS = true;

// Friendly names for the activity log
const LABELS = [
  ['POST', /^\/sales\/?$/, () => 'Made a sale'],
  ['POST', /^\/sales\/(\d+)\/refunds\/?$/, (m) => `Refunded sale #${m[1]}`],
  ['POST', /^\/products\/?$/, () => 'Added a product'],
  ['PUT', /^\/products\/(\d+)$/, (m) => `Edited product #${m[1]}`],
  ['DELETE', /^\/products\/(\d+)$/, (m) => `Deleted product #${m[1]}`],
  ['POST', /^\/categories\/?$/, () => 'Added a category'],
  ['PUT', /^\/categories\/(\d+)$/, (m) => `Renamed category #${m[1]}`],
  ['DELETE', /^\/categories\/(\d+)$/, (m) => `Deleted category #${m[1]}`],
  ['POST', /^\/stock\/adjust\/?$/, () => 'Adjusted stock'],
  ['POST', /^\/suppliers\/?$/, () => 'Added a supplier'],
  ['PUT', /^\/suppliers\/(\d+)$/, (m) => `Edited supplier #${m[1]}`],
  ['DELETE', /^\/suppliers\/(\d+)$/, (m) => `Deleted supplier #${m[1]}`],
  ['POST', /^\/purchase-orders\/?$/, () => 'Created a purchase order'],
  ['POST', /^\/purchase-orders\/(\d+)\/receive\/?$/, (m) => `Received purchase order #${m[1]}`],
  ['POST', /^\/purchase-orders\/(\d+)\/cancel\/?$/, (m) => `Cancelled purchase order #${m[1]}`],
  ['POST', /^\/batches\/(\d+)\/write-off\/?$/, (m) => `Wrote off batch #${m[1]}`],
  ['POST', /^\/customers\/?$/, () => 'Added a customer'],
  ['PUT', /^\/customers\/(\d+)$/, (m) => `Edited customer #${m[1]}`],
  ['DELETE', /^\/customers\/(\d+)$/, (m) => `Deleted customer #${m[1]}`],
  ['POST', /^\/customers\/(\d+)\/points\/?$/, (m) => `Adjusted loyalty points for customer #${m[1]}`],
  ['POST', /^\/customers\/(\d+)\/payments\/?$/, (m) => `Recorded a payment from customer #${m[1]}`],
  ['PUT', /^\/loyalty\/settings\/?$/, () => 'Changed the loyalty rules'],
  ['POST', /^\/users\/?$/, () => 'Created a staff account'],
  ['PUT', /^\/users\/(\d+)$/, (m) => `Edited staff account #${m[1]}`],
  ['POST', /^\/users\/(\d+)\/reset-password\/?$/, (m) => `Reset the password of staff account #${m[1]}`],
  ['POST', /^\/shifts\/open\/?$/, () => 'Opened a shift'],
  ['POST', /^\/shifts\/(\d+)\/close\/?$/, (m) => `Closed shift #${m[1]}`],
  ['POST', /^\/attendance\/clock-in\/?$/, () => 'Clocked in'],
  ['POST', /^\/attendance\/clock-out\/?$/, () => 'Clocked out'],
  ['POST', /^\/attendance\/(\d+)\/clock-out\/?$/, (m) => `Closed attendance record #${m[1]}`],
  ['POST', /^\/expenses\/?$/, () => 'Added an expense'],
  ['PUT', /^\/expenses\/(\d+)$/, (m) => `Edited expense #${m[1]}`],
  ['DELETE', /^\/expenses\/(\d+)$/, (m) => `Deleted expense #${m[1]}`],
];

function describe(method, path) {
  for (const [m, re, text] of LABELS) {
    if (m !== method) continue;
    const match = path.match(re);
    if (match) return text(match);
  }
  return `${method} ${path}`;
}

function logActivity(userId, action, { method = null, path = null, status = null, ip = null } = {}) {
  return pool
    .query(
      'INSERT INTO activity_logs (user_id, action, method, path, status_code, ip) VALUES ($1,$2,$3,$4,$5,$6)',
      [userId, action, method, path, status, ip]
    )
    .catch((err) => console.error('Could not write activity log', err.message));
}

const TAKES_SALE_MONEY = (path) => /^\/sales\/?$/.test(path) || /^\/customers\/\d+\/payments\/?$/.test(path);
const TOUCHES_CASH = (path) => TAKES_SALE_MONEY(path) || /^\/sales\/\d+\/refunds\/?$/.test(path);

// Runs after requireAuth: checks the role, trims what cashiers may send, ties money to the right shift,
// and keeps the activity log
async function authorize(req, res, next) {
  try {
    const role = req.user.role;
    const rule = RULES.find(([m, re]) => m === req.method && re.test(req.path));
    const allowed = role === 'admin' || (rule && rule[2].includes(role));

    if (!allowed) {
      return res.status(403).json({ error: 'You do not have permission to do that' });
    }

    // a cashier can add a customer, but not set membership, discounts or credit
    if (role !== 'admin' && req.method === 'POST' && /^\/customers\/?$/.test(req.path) && req.body) {
      delete req.body.membership;
      delete req.body.discount_percent;
      delete req.body.credit_limit;
    }

    // money taken or paid out belongs to the person's open shift (till)
    if (req.method === 'POST' && TOUCHES_CASH(req.path)) {
      const open = await pool.query("SELECT id FROM shifts WHERE user_id = $1 AND status = 'open'", [req.user.id]);
      req.shiftId = open.rowCount ? open.rows[0].id : null;
      if (role === 'cashier' && REQUIRE_SHIFT_FOR_CASHIERS && !req.shiftId && TAKES_SALE_MONEY(req.path)) {
        return res.status(409).json({
          error: 'Please open your shift (Shift tab) before taking money.',
          code: 'NO_SHIFT',
        });
      }
    }

    // record every successful change (never the request body, so no passwords or private data are stored)
    if (req.method !== 'GET') {
      const path = req.path;
      res.on('finish', () => {
        if (res.statusCode < 400) {
          logActivity(req.user.id, describe(req.method, path), {
            method: req.method,
            path: req.originalUrl.split('?')[0],
            status: res.statusCode,
            ip: req.ip,
          });
        }
      });
    }

    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { authorize, logActivity, describe, CASHIER_MAX_DISCOUNT_PERCENT, REQUIRE_SHIFT_FOR_CASHIERS };