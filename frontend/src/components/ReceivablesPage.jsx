import { useState, useEffect } from 'react';
import { getReceivables } from '../api';
import useDebounce from '../hooks/useDebounce';
import { fmt, toCents } from '../utils/money';
import PaymentDialog from './PaymentDialog';

const PAGE_SIZE = 15;

// Everyone who owes money, oldest debt first
export default function ReceivablesPage() {
  const [search, setSearch] = useState('');
  const [overdue, setOverdue] = useState(false);
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [paying, setPaying] = useState(null);

  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getReceivables({ search: debouncedSearch.trim(), overdue, page, limit: PAGE_SIZE }, controller.signal)
      .then((r) => {
        setRows(r.data);
        setSummary(r.summary);
        setTotalPages(r.totalPages);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setError(err.message || 'Could not load receivables');
        setLoading(false);
      });
    return () => controller.abort();
  }, [debouncedSearch, overdue, page, reloadKey]);

  return (
    <div className="page">
      <header className="topbar">
        <h1>🧾 Receivables</h1>
        <span className="muted">money customers owe you</span>
      </header>

      {summary && (
        <div className="cards three">
          <div className="card red">
            <div className="muted small">Total outstanding</div>
            <div className="big">{fmt(toCents(summary.total_outstanding))}</div>
          </div>
          <div className="card">
            <div className="muted small">Customers who owe</div>
            <div className="big">{summary.customers_owing}</div>
          </div>
          <div className="card amber">
            <div className="muted small">Overdue (unpaid over {summary.overdue_days} days)</div>
            <div className="big">{fmt(toCents(summary.overdue_amount))}</div>
          </div>
        </div>
      )}

      <div className="filters">
        <input
          type="text"
          placeholder="🔍 Search name, phone or customer number"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={overdue}
            onChange={(e) => { setOverdue(e.target.checked); setPage(1); }}
          />
          Overdue only
        </label>
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      <div className={`table-wrap ${loading ? 'loading' : ''}`}>
        <table>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Phone</th>
              <th className="right">Owes</th>
              <th className="right">Credit limit</th>
              <th>Oldest unpaid</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <td>
                  <strong>{c.name}</strong>
                  <div className="muted small">{c.customer_no}</div>
                </td>
                <td>{c.phone || '—'}</td>
                <td className="right owes">{fmt(toCents(c.balance_due))}</td>
                <td className="right">{fmt(toCents(c.credit_limit))}</td>
                <td>
                  {c.oldest_unpaid ? (
                    <>
                      {new Date(c.oldest_unpaid).toLocaleDateString()}{' '}
                      <span className={`exp ${c.days_outstanding > summary.overdue_days ? 'expired' : 'soon'}`}>
                        {c.days_outstanding} days
                      </span>
                    </>
                  ) : '—'}
                </td>
                <td className="actions-col">
                  <button className="icon-btn" onClick={() => setPaying(c)}>💵 Record payment</button>
                </td>
              </tr>
            ))}
            {!loading && rows.length === 0 && !error && (
              <tr><td colSpan="6" className="empty">🎉 Nobody owes you anything</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="pagination">
        <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>◀ Prev</button>
        <span>Page {page} of {totalPages}</span>
        <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>Next ▶</button>
      </div>

      {paying && (
        <PaymentDialog
          customer={paying}
          onClose={() => setPaying(null)}
          onDone={() => {
            setPaying(null);
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}