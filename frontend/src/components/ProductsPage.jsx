import { useState, useEffect } from 'react';
import { getProducts, getCategories } from '../api';
import useDebounce from '../hooks/useDebounce';

const PAGE_SIZE = 20;

export default function ProductsPage() {
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(1);

  const [products, setProducts] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const debouncedSearch = useDebounce(search, 300);

  // Load categories once (only ones that have products, biggest first)
  useEffect(() => {
    const controller = new AbortController();
    getCategories(controller.signal)
      .then((list) =>
        setCategories(
          list.filter((c) => c.product_count > 0).sort((a, b) => b.product_count - a.product_count)
        )
      )
      .catch(() => {});
    return () => controller.abort();
  }, []);

  // Load products whenever search, category or page changes
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');

    getProducts(
      { search: debouncedSearch, categoryId, page, limit: PAGE_SIZE },
      controller.signal
    )
      .then((result) => {
        setProducts(result.data);
        setTotal(result.total);
        setTotalPages(result.totalPages);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setError(err.message || 'Could not load products');
        setLoading(false);
      });

    return () => controller.abort();
  }, [debouncedSearch, categoryId, page]);

  const handleSearch = (e) => {
    setSearch(e.target.value);
    setPage(1);
  };

  const handleCategory = (e) => {
    setCategoryId(e.target.value);
    setPage(1);
  };

  return (
    <div className="page">
      <header className="topbar">
        <h1>💊 POS System</h1>
        <span className="muted">{total.toLocaleString()} products</span>
      </header>

      <div className="filters">
        <input
          type="text"
          placeholder="🔍 Search by name, generic name, SKU or barcode..."
          value={search}
          onChange={handleSearch}
          autoFocus
        />
        <select value={categoryId} onChange={handleCategory}>
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.product_count})
            </option>
          ))}
        </select>
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      <div className={`table-wrap ${loading ? 'loading' : ''}`}>
        <table>
          <thead>
            <tr>
              <th>SKU</th>
              <th>Name</th>
              <th>Generic</th>
              <th>Category</th>
              <th>Pack</th>
              <th className="right">Price</th>
              <th className="right">Stock</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td className="muted">{p.sku}</td>
                <td>
                  <strong>{p.brand_name}</strong>
                  {p.requires_prescription && <span className="badge">Rx</span>}
                  {p.manufacturer && <div className="muted small">{p.manufacturer}</div>}
                </td>
                <td>{p.generic_name || '—'}</td>
                <td>{p.category_name || '—'}</td>
                <td>{p.pack_size || '—'}</td>
                <td className="right">
                  {Number(p.selling_price) > 0 ? `Rs ${Number(p.selling_price).toLocaleString()}` : '—'}
                </td>
                <td className="right">{p.stock_quantity}</td>
              </tr>
            ))}
            {!loading && products.length === 0 && !error && (
              <tr>
                <td colSpan="7" className="empty">No products found</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="pagination">
        <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>
          ◀ Prev
        </button>
        <span>
          Page {page} of {totalPages}
        </span>
        <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>
          Next ▶
        </button>
      </div>
    </div>
  );
}