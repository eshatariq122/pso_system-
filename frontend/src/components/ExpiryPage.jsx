import { useState, useEffect } from 'react';
import { getExpiry, writeOffBatch } from '../api';
import useDebounce from '../hooks/useDebounce';
import { fmt, toCents } from '../utils/money';

const PAGE_SIZE = 15;

const STATUSES = [
  { id: '', label: 'Expired + expiring soon' },
  { id: 'expired', label: 'Expired only' },
  { id: 'soon', label: 'Expiring soon only' },
];

const WINDOWS = [30, 60, 90, 180, 365];

const daysLabel = (d) =>
  d < 0
    ? `Expired ${-d} day${-d === 1 ? '' : 's'} ago`
    : d === 0
      ? 'Expires today'
      : `${d} day${d === 1 ? '' : 's'} left`;

export default function ExpiryPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [days, setDays] = useState(90);
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getExpiry({ search: debouncedSearch.trim(), status, days, page, limit: PAGE_SIZE }, controller.signal)
      .then((r) => {
        setRows(r.data);
        setSummary(r.summary);
        setTotal(r.total);
        setTotalPages(r.totalPages);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setError(err.message || 'Could not load expiry data');
        setLoading(false);
      });
    return () => controller.abort();
  }, [debouncedSearch, status, days, page, reloadKey]);

  const writeOff = async (b) => {
    const label = `${b.quantity_remaining} x ${b.brand_name}${b.batch_no ? ` (batch ${b.batch_no})` : ''}`;
    if (!window.confirm(`Write off ${label}?\n\nThey will be removed from your stock.`)) return;
    try {
      await writeOffBatch(b.id, {});
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err.message || 'Could not write off batch');
    }
  };

  return (
    <div className="page">
      <header className="topbar">
        <h1>⏳ Expiry Tracking</h1>
        <span className="muted">{total} batches</span>
      </header>

      {summary && (
        <div className="cards">
          <div className="card red">
            <div className="muted small">Already expired</div>
            <div className="big">{summary.expired_units} units</div>
            <div className="muted small">Stock value {fmt(toCents(summary.expired_value))}</div>
          </div>
          <div className="card amber">
            <div className="muted small">Expiring within {summary.days} days</div>
            <div className="big">{summary.soon_units} units</div>
            <div className="muted small">Stock value {fmt(toCents(summary.soon_value))}</div>
          </div>
        </div>
      )}

      <div className="filters">
        <input
          type="text"
          placeholder="🔍 Search product, SKU or batch number"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          {STATUSES.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
        <select value={days} onChange={(e) => { setDays(Number(e.target.value)); setPage(1); }}>
          {WINDOWS.map((d) => (
            <option key={d} value={d}>Within {d} days</option>
          ))}
        </select>
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      <div className={`table-wrap ${loading ? 'loading' : ''}`}>
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th>Batch</th>
              <th>Expiry date</th>
              <th>Status</th>
              <th className="right">Units left</th>
              <th className="right">Value</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id}>
                <td>
                  <strong>{b.brand_name}</strong>
                  <div className="muted small">{b.sku}{b.pack_size ? ` · ${b.pack_size}` : ''}</div>
                </td>
                <td>{b.batch_no || '—'}</td>
                <td>{b.expiry_date}</td>
                <td>
                  <span className={`exp ${b.days_left < 0 ? 'expired' : 'soon'}`}>{daysLabel(b.days_left)}</span>
                </td>
                <td className="right">{b.quantity_remaining}</td>
                <td className="right">
                  {b.cost_price === null ? '—' : fmt(toCents(b.cost_price) * b.quantity_remaining)}
                </td>
                <td className="actions-col">
                  <button className="icon-btn danger-btn" onClick={() => writeOff(b)}>Write off</button>
                </td>
              </tr>
            ))}
            {!loading && rows.length === 0 && !error && (
              <tr><td colSpan="7" className="empty">🎉 Nothing expired or expiring in this window</td></tr>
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