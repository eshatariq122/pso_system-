import { useState, useEffect } from 'react';
import { getProducts, getCategories, deleteProduct } from '../api';
import useDebounce from '../hooks/useDebounce';
import ProductForm from './ProductForm';
import StockAdjustDialog from './StockAdjustDialog';

const PAGE_SIZE = 20;

export default function ProductsPage({ initialLowStock = false }) {
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [lowStock, setLowStock] = useState(initialLowStock);
  const [page, setPage] = useState(1);

  const [products, setProducts] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(null); // null = closed, 'new' = add form, or a product
    const [adjusting, setAdjusting] = useState(null); // product whose stock is being adjusted

  const debouncedSearch = useDebounce(search, 300);

  // Categories (all of them, A-Z)
  useEffect(() => {
    const controller = new AbortController();
    getCategories(controller.signal)
      .then((list) => setCategories(list))
      .catch(() => {});
    return () => controller.abort();
  }, [reloadKey]);

  // Products
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getProducts(
      { search: debouncedSearch, categoryId, lowStock, page, limit: PAGE_SIZE },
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
  }, [debouncedSearch, categoryId, lowStock, page, reloadKey]);

  const filterCategories = categories
    .filter((c) => c.product_count > 0)
    .sort((a, b) => b.product_count - a.product_count);

  const handleSaved = () => {
    setEditing(null);
    setReloadKey((k) => k + 1);
  };

  const handleCategoryAdded = (created) => {
    setCategories((list) =>
      [...list, { ...created, product_count: 0 }].sort((a, b) => a.name.localeCompare(b.name))
    );
  };

  const handleDelete = async (p) => {
    if (!window.confirm(`Delete "${p.brand_name}"?\n\nIt will be hidden from sales. Past receipts are not affected.`)) return;
    try {
      await deleteProduct(p.id);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err.message || 'Could not delete product');
    }
  };

  const stockClass = (p) =>
    p.stock_quantity <= 0 ? 'stock out' : p.stock_quantity <= p.min_stock_level ? 'stock low' : 'stock';

  return (
    <div className="page">
      <header className="topbar">
        <h1>📦 Products</h1>
        <div className="topbar-right">
          <span className="muted">{total.toLocaleString()} products</span>
          <button className="btn-primary" onClick={() => setEditing('new')}>＋ Add product</button>
        </div>
      </header>

      <div className="filters">
        <input
          type="text"
          placeholder="🔍 Search by name, generic name, SKU or barcode..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <select value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setPage(1); }}>
          <option value="">All categories</option>
          {filterCategories.map((c) => (
            <option key={c.id} value={c.id}>{c.name} ({c.product_count})</option>
          ))}
        </select>
        <label className="check">
          <input
            type="checkbox"
            checked={lowStock}
            onChange={(e) => { setLowStock(e.target.checked); setPage(1); }}
          />
          Low stock only
        </label>
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      <div className={`table-wrap ${loading ? 'loading' : ''}`}>
        <table>
          <thead>
            <tr>
              <th>SKU</th>
              <th>Name</th>
              <th>Category</th>
              <th>Pack</th>
              <th className="right">Price</th>
              <th className="right">Cost</th>
              <th className="right">Stock</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id}>
                <td className="muted">{p.sku}</td>
                <td>
                  <strong>{p.brand_name}</strong>
                  {p.requires_prescription && <span className="badge">Rx</span>}
                  <div className="muted small">
                    {[p.generic_name, p.manufacturer].filter(Boolean).join(' · ')}
                  </div>
                </td>
                <td>{p.category_name || '—'}</td>
                <td>{p.pack_size || '—'}</td>
                <td className="right">
                  {Number(p.selling_price) > 0 ? `Rs ${Number(p.selling_price).toLocaleString()}` : '—'}
                </td>
                <td className="right">
                  {p.cost_price !== null ? `Rs ${Number(p.cost_price).toLocaleString()}` : '—'}
                </td>
                <td className="right">
                  <span className={stockClass(p)}>{p.stock_quantity}</span>
                  {p.stock_quantity > 0 && p.stock_quantity <= p.min_stock_level && (
                    <div className="small stock low">Low</div>
                  )}
                  {p.stock_quantity <= 0 && <div className="small stock out">Out</div>}
                </td>
                <td className="actions-col">
                  <button className="icon-btn" onClick={() => setAdjusting(p)}>Stock</button>
                  <button className="icon-btn" onClick={() => setEditing(p)}>Edit</button>
                  <button className="icon-btn danger-btn" onClick={() => handleDelete(p)}>Delete</button>
                </td>
              </tr>
            ))}
            {!loading && products.length === 0 && !error && (
              <tr><td colSpan="8" className="empty">No products found</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="pagination">
        <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>◀ Prev</button>
        <span>Page {page} of {totalPages}</span>
        <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>Next ▶</button>
      </div>

          {adjusting && (
        <StockAdjustDialog
          product={adjusting}
          onClose={() => setAdjusting(null)}
          onDone={() => {
            setAdjusting(null);
            setReloadKey((k) => k + 1);
          }}
        />
      )}

      {editing && (
        <ProductForm
          product={editing === 'new' ? null : editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={handleSaved}
          onCategoryAdded={handleCategoryAdded}
        />
      )}
    </div>
  );
}