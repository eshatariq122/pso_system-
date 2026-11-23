import { useState, useEffect } from 'react';
import { getMovements } from '../api';
import useDebounce from '../hooks/useDebounce';

const PAGE_SIZE = 20;
const todayStr = () => new Date().toLocaleDateString('en-CA');

const TYPES = [
  { id: '', label: 'All types' },
  { id: 'sale', label: 'Sales' },
  { id: 'refund_return', label: 'Refund returns' },
  { id: 'adjustment', label: 'Adjustments' },
  { id: 'purchase', label: 'Purchases' },
  { id: 'opening', label: 'Opening balance' },
];

const TYPE_LABELS = Object.fromEntries(TYPES.filter((t) => t.id).map((t) => [t.id, t.label]));

export default function StockHistoryPage() {
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getMovements(
      { search: debouncedSearch.trim(), type, from, to, page, limit: PAGE_SIZE },
      controller.signal
    )
      .then((r) => {
        setRows(r.data);
        setTotal(r.total);
        setTotalPages(r.totalPages);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setError(err.message || 'Could not load stock history');
        setLoading(false);
      });
    return () => controller.abort();
  }, [debouncedSearch, type, from, to, page]);

  const onFilter = (setter) => (e) => {
    setter(e.target.value);
    setPage(1);
  };

  const clearFilters = () => {
    setSearch('');
    setType('');
    setFrom('');
    setTo('');
    setPage(1);
  };

  return (
    <div className="page">
      <header className="topbar">
        <h1>📜 Stock History</h1>
        <span className="muted">{total.toLocaleString()} movements</span>
      </header>

      <div className="filters">
        <input
          type="text"
          placeholder="🔍 Search product name or SKU"
          value={search}
          onChange={onFilter(setSearch)}
        />
        <select value={type} onChange={onFilter(setType)}>
          {TYPES.map((t) => (
            <option key={t.id} value={t.id}>{t.label}</option>
          ))}
        </select>
        <input type="date" value={from} onChange={onFilter(setFrom)} title="From" />
        <input type="date" value={to} onChange={onFilter(setTo)} title="To" />
        <button
          className="chip"
          onClick={() => {
            setFrom(todayStr());
            setTo(todayStr());
            setPage(1);
          }}
        >
          Today
        </button>
        <button className="chip" onClick={clearFilters}>Clear</button>
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      <div className={`table-wrap ${loading ? 'loading' : ''}`}>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Product</th>
              <th>Type</th>
              <th className="right">Change</th>
              <th className="right">Stock after</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <td>{new Date(m.created_at).toLocaleString()}</td>
                <td>
                  <strong>{m.brand_name}</strong>
                  <div className="muted small">{m.sku}</div>
                </td>
                <td><span className={`move-type ${m.movement_type}`}>{TYPE_LABELS[m.movement_type] || m.movement_type}</span></td>
                <td className={`right change ${m.quantity_change > 0 ? 'plus' : 'minus'}`}>
                  {m.quantity_change > 0 ? '+' : ''}{m.quantity_change}
                </td>
                <td className="right">{m.stock_after}</td>
                <td className="small">
                  {m.reference && <strong>{m.reference}</strong>}
                  {m.reference && m.reason && ' · '}
                  {m.reason}
                </td>
              </tr>
            ))}
            {!loading && rows.length === 0 && !error && (
              <tr><td colSpan="6" className="empty">No stock movements found</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="pagination">
        <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>◀ Prev</button>
        <span>Page {page} of {totalPages}</span>
        <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>Next ▶</button>
      </div>
    </div>
  );
}