const API_URL = 'http://localhost:5000/api';

// the login token is kept in the browser so a page refresh does not log you out
const TOKEN_KEY = 'pos_token';
export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (token) =>
  token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY);

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  const data = await res.json().catch(() => null);

  // logged out (or the account was turned off): tell the app to show the login screen
  if (res.status === 401 && token) window.dispatchEvent(new Event('auth:expired'));

  if (!res.ok) throw new Error(data?.error || 'Request failed');
  return data;
}


export function getProducts({ search, categoryId, lowStock, page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  if (search) params.set('search', search);
  if (categoryId) params.set('category_id', categoryId);
  if (lowStock) params.set('low_stock', 'true');
  return request(`/products?${params}`, { signal });
}

export function getCategories(signal) {
  return request('/categories', { signal });
}

export function getProductByBarcode(code) {
  return request(`/products/barcode/${encodeURIComponent(code)}`);
}

export function createSale(body) {
  return request('/sales', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function getSales({ search, from, to, customerId, page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  if (search) params.set('search', search);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (customerId) params.set('customer_id', customerId);
  return request(`/sales?${params}`, { signal });
}

export function getSale(id) {
  return request(`/sales/${id}`);
}

export function refundSale(saleId, body) {
  return request(`/sales/${saleId}/refunds`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const jsonOptions = (method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export function createCategory(name) {
  return request('/categories', jsonOptions('POST', { name }));
}

export function createProduct(body) {
  return request('/products', jsonOptions('POST', body));
}

export function updateProduct(id, body) {
  return request(`/products/${id}`, jsonOptions('PUT', body));
}

export function deleteProduct(id) {
  return request(`/products/${id}`, { method: 'DELETE' });
}

export function adjustStock(body) {
  return request('/stock/adjust', jsonOptions('POST', body));
}

export function getMovements({ search, type, from, to, page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  if (search) params.set('search', search);
  if (type) params.set('type', type);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return request(`/stock/movements?${params}`, { signal });
}

// ---------- suppliers ----------
export function getSuppliers({ search } = {}, signal) {
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  return request(`/suppliers?${params}`, { signal });
}

export function createSupplier(body) {
  return request('/suppliers', jsonOptions('POST', body));
}

export function updateSupplier(id, body) {
  return request(`/suppliers/${id}`, jsonOptions('PUT', body));
}

export function deleteSupplier(id) {
  return request(`/suppliers/${id}`, { method: 'DELETE' });
}

// ---------- purchase orders ----------
export function getPurchaseOrders({ search, status, page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  if (search) params.set('search', search);
  if (status) params.set('status', status);
  return request(`/purchase-orders?${params}`, { signal });
}

export function getPurchaseOrder(id) {
  return request(`/purchase-orders/${id}`);
}

export function createPurchaseOrder(body) {
  return request('/purchase-orders', jsonOptions('POST', body));
}

export function receivePurchaseOrder(id, body) {
  return request(`/purchase-orders/${id}/receive`, jsonOptions('POST', body));
}

export function cancelPurchaseOrder(id) {
  return request(`/purchase-orders/${id}/cancel`, { method: 'POST' });
}

// ---------- expiry / batches ----------
export function getExpiry({ search, status, days, page, limit }, signal) {
  const params = new URLSearchParams({ page, limit, days });
  if (search) params.set('search', search);
  if (status) params.set('status', status);
  return request(`/batches/expiry?${params}`, { signal });
}

export function writeOffBatch(id, body = {}) {
  return request(`/batches/${id}/write-off`, jsonOptions('POST', body));
}
// ---------- inventory dashboard ----------
export function getInventoryValuation(signal, categories = 10) {
  return request(`/inventory/valuation?categories=${categories}`, { signal });
}

export function getInventoryAlerts(signal) {
  return request('/inventory/alerts', { signal });
}

// ---------- customers ----------
export function getCustomers({ search, membership, sort, inactiveDays, owing, page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  if (search) params.set('search', search);
  if (membership) params.set('membership', membership);
  if (owing) params.set('owing', owing);
  if (sort) params.set('sort', sort);
  if (inactiveDays) params.set('inactive_days', inactiveDays);
    if (owing) params.set('owing', 'true');
  return request(`/customers?${params}`, { signal });
}

export function getCustomer(id) {
  return request(`/customers/${id}`);
}

export function createCustomer(body) {
  return request('/customers', jsonOptions('POST', body));
}

export function updateCustomer(id, body) {
  return request(`/customers/${id}`, jsonOptions('PUT', body));
}

export function deleteCustomer(id) {
  return request(`/customers/${id}`, { method: 'DELETE' });
}

// ---------- loyalty ----------
export function getLoyaltySettings() {
  return request('/loyalty/settings');
}

export function updateLoyaltySettings(body) {
  return request('/loyalty/settings', jsonOptions('PUT', body));
}

export function getCustomerLoyalty(id, { page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  return request(`/customers/${id}/loyalty?${params}`, { signal });
}

export function adjustCustomerPoints(id, body) {
  return request(`/customers/${id}/points`, jsonOptions('POST', body));
}

// ---------- credit ----------
export function getCustomerCredit(id, { page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  return request(`/customers/${id}/credit?${params}`, { signal });
}

export function recordCustomerPayment(id, body) {
  return request(`/customers/${id}/payments`, jsonOptions('POST', body));
}

export function getReceivables({ search, overdue, page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  if (search) params.set('search', search);
  if (overdue) params.set('overdue', 'true');
  return request(`/credit/receivables?${params}`, { signal });
}

// ---------- login and staff ----------
export const getAuthStatus = () => request('/auth/status');
export const setupAdmin = (body) => request('/auth/setup', jsonOptions('POST', body));
export const login = (username, password) => request('/auth/login', jsonOptions('POST', { username, password }));
export const logout = () => request('/auth/logout', { method: 'POST' });
export const getMe = () => request('/auth/me');
export const changePassword = (body) => request('/auth/change-password', jsonOptions('POST', body));

export const getUsers = () => request('/users');
export const createUser = (body) => request('/users', jsonOptions('POST', body));
export const updateUser = (id, body) => request(`/users/${id}`, jsonOptions('PUT', body));
export const resetUserPassword = (id, password) =>
  request(`/users/${id}/reset-password`, jsonOptions('POST', { password }));

export function getLoginHistory({ userId, page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  if (userId) params.set('user_id', userId);
  return request(`/logs/logins?${params}`, { signal });
}

export function getActivityLog({ userId, search, page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  if (userId) params.set('user_id', userId);
  if (search) params.set('search', search);
  return request(`/logs/activity?${params}`, { signal });
}

// ---------- shifts, attendance, performance ----------
export const getCurrentShift = () => request('/shifts/current');
export const openShift = (openingCash) => request('/shifts/open', jsonOptions('POST', { opening_cash: openingCash }));
export const closeShift = (id, body) => request(`/shifts/${id}/close`, jsonOptions('POST', body));
export const getShift = (id) => request(`/shifts/${id}`);

export function getShifts({ userId, page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  if (userId) params.set('user_id', userId);
  return request(`/shifts?${params}`, { signal });
}

export const getAttendanceStatus = () => request('/attendance/status');
export const clockIn = () => request('/attendance/clock-in', { method: 'POST' });
export const clockOut = () => request('/attendance/clock-out', { method: 'POST' });

export function getAttendance({ userId, from, to, page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  if (userId) params.set('user_id', userId);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return request(`/attendance?${params}`, { signal });
}

export function getAttendanceSummary({ from, to }) {
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return request(`/attendance/summary?${params}`);
}

export const closeAttendanceRecord = (id, clockOutTime) =>
  request(`/attendance/${id}/clock-out`, jsonOptions('POST', clockOutTime ? { clock_out: clockOutTime } : {}));

export function getPerformance({ from, to }, signal) {
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return request(`/reports/performance?${params}`, { signal });
}

// ---------- reports and expenses ----------
const rangeParams = ({ from, to }, extra = {}) => {
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== '' && v !== null) params.set(k, v);
  return params;
};

export const getSalesReport = ({ from, to, group }, signal) =>
  request(`/reports/sales?${rangeParams({ from, to }, { group })}`, { signal });

export const getCompare = ({ from, to, mode }, signal) =>
  request(`/reports/compare?${rangeParams({ from, to }, { mode })}`, { signal });

export const getProductReport = ({ from, to, sort, limit }, signal) =>
  request(`/reports/products?${rangeParams({ from, to }, { sort, limit })}`, { signal });

export const getCategoryReport = ({ from, to, limit }, signal) =>
  request(`/reports/categories?${rangeParams({ from, to }, { limit })}`, { signal });

export const getPaymentReport = ({ from, to }, signal) =>
  request(`/reports/payments?${rangeParams({ from, to })}`, { signal });

export const getExpenses = ({ from, to, category, page, limit }, signal) =>
  request(`/expenses?${rangeParams({ from, to }, { category, page, limit })}`, { signal });

export const getExpenseSummary = ({ from, to }) => request(`/expenses/summary?${rangeParams({ from, to })}`);
export const createExpense = (body) => request('/expenses', jsonOptions('POST', body));
export const updateExpense = (id, body) => request(`/expenses/${id}`, jsonOptions('PUT', body));
export const deleteExpense = (id) => request(`/expenses/${id}`, { method: 'DELETE' });