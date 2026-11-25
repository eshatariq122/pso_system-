const API_URL = 'http://localhost:5000/api';

async function request(path, options = {}) {
  const res = await fetch(`${API_URL}${path}`, options);
  const data = await res.json().catch(() => null);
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
export function getCustomers({ search, membership, sort, inactiveDays, page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  if (search) params.set('search', search);
  if (membership) params.set('membership', membership);
  if (sort) params.set('sort', sort);
  if (inactiveDays) params.set('inactive_days', inactiveDays);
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