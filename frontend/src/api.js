const API_URL = 'http://localhost:5000/api';

async function request(path, options = {}) {
  const res = await fetch(`${API_URL}${path}`, options);
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || 'Request failed');
  return data;
}

export function getProducts({ search, categoryId, page, limit }, signal) {
  const params = new URLSearchParams({ page, limit });
  if (search) params.set('search', search);
  if (categoryId) params.set('category_id', categoryId);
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