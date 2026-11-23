import { useState, useEffect } from 'react';
import { getPurchaseOrders } from '../api';
import useDebounce from '../hooks/useDebounce';
import { fmt, toCents } from '../utils/money';
import PurchaseOrderForm from './PurchaseOrderForm';
import PurchaseDetail from './PurchaseDetail';

const PAGE_SIZE = 15;

const STATUSES = [
  { id: '', label: 'All statuses' },
  { id: 'ordered', label: 'Ordered (waiting)' },
  { id: 'received', label: 'Received' },
  { id: 'cancelled', label: 'Cancelled' },
];

export default function PurchasesPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);

  const [orders, setOrders] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState(null);

  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getPurchaseOrders(
      { search: debouncedSearch.trim(), status, page, limit: PAGE_SIZE },
      controller.signal
    )
      .then((r) => {
        setOrders(r.data);
        setTotal(r.total);
        setTotalPages(r.totalPages);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setError(err.message || 'Could not load purchase orders');
        setLoading(false);
      });
    return () => controller.abort();
  }, [debouncedSearch, status, page, reloadKey]);

  return (
    <div className="page">
      <header className="topbar">
        <h1>📥 Purchase Orders</h1>
        <div className="topbar-right">
          <span className="muted">{total} orders</span>
          <button className="btn-primary" onClick={() => setCreating(true)}>＋ New purchase order</button>
        </div>
      </header>

      <div className="filters">
        <input
          type="text"
          placeholder="🔍 Search PO number, supplier or invoice"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          {STATUSES.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      <div className={`table-wrap ${loading ? 'loading' : ''}`}>
        <table>
          <thead>
            <tr>
              <th>PO number</th>
              <th>Date</th>
              <th>Supplier</th>
              <th className="right">Items</th>
              <th className="right">Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className="clickable" onClick={() => setOpenId(o.id)}>
                <td><strong>{o.po_no}</strong></td>
                <td>{new Date(o.created_at).toLocaleDateString()}</td>
                <td>{o.supplier_name}</td>
                <td className="right">{o.item_count}</td>
                <td className="right">{fmt(toCents(o.total_cost))}</td>
                <td><span className={`status ${o.status}`}>{o.status}</span></td>
              </tr>
            ))}
            {!loading && orders.length === 0 && !error && (
              <tr><td colSpan="6" className="empty">No purchase orders yet</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="pagination">
        <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>◀ Prev</button>
        <span>Page {page} of {totalPages}</span>
        <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>Next ▶</button>
      </div>

      {creating && (
        <PurchaseOrderForm
          onClose={() => setCreating(false)}
          onCreated={(created) => {
            setCreating(false);
            setReloadKey((k) => k + 1);
            setOpenId(created.id);
          }}
        />
      )}

      {openId && (
        <PurchaseDetail
          id={openId}
          onClose={() => setOpenId(null)}
          onChanged={() => setReloadKey((k) => k + 1)}
        />
      )}
    </div>
  );
}