import { useState, useEffect } from 'react';
import { getSales, getSale } from '../api';
import useDebounce from '../hooks/useDebounce';
import { fmt, toCents } from '../utils/money';
import Receipt, { PrintableReceipt } from './Receipt';
import RefundDialog from './RefundDialog';
import { useAuth } from './AuthContext';

const PAGE_SIZE = 15;
const todayStr = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD

export default function SalesPage() {
     const { isAdmin } = useAuth();
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);

  const [sales, setSales] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [refunding, setRefunding] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getSales(
      { search: debouncedSearch.trim(), from, to, page, limit: PAGE_SIZE },
      controller.signal
    )
      .then((r) => {
        setSales(r.data);
        setTotal(r.total);
        setTotalPages(r.totalPages);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setError(err.message || 'Could not load sales');
        setLoading(false);
      });
    return () => controller.abort();
  }, [debouncedSearch, from, to, page, reloadKey]);

  const openSale = async (id) => {
    try {
      setSelected(await getSale(id));
    } catch (err) {
      setError(err.message || 'Could not open sale');
    }
  };

  const closeModal = () => {
    setSelected(null);
    setRefunding(false);
  };

  const canRefund =
    selected && selected.items.some((i) => i.quantity - i.returned_quantity > 0);

  const changeFilter = (setter) => (e) => {
    setter(e.target.value);
    setPage(1);
  };

  const setToday = () => {
    setFrom(todayStr());
    setTo(todayStr());
    setPage(1);
  };

  const clearFilters = () => {
    setSearch('');
    setFrom('');
    setTo('');
    setPage(1);
  };

  return (
    <div className="page">
      <header className="topbar">
        <h1>🧾 Sales History</h1>
        <span className="muted">{total.toLocaleString()} sales</span>
      </header>

      <div className="filters">
        <input
          type="text"
          placeholder="🔍 Search invoice number (e.g. INV-000012)"
          value={search}
          onChange={changeFilter(setSearch)}
        />
        <input type="date" value={from} onChange={changeFilter(setFrom)} title="From" />
        <input type="date" value={to} onChange={changeFilter(setTo)} title="To" />
        <button className="chip" onClick={setToday}>Today</button>
        <button className="chip" onClick={clearFilters}>Clear</button>
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      <div className={`table-wrap ${loading ? 'loading' : ''}`}>
        <table>
          <thead>
            <tr>
              <th>Invoice</th>
              <th>Date</th>
              <th className="right">Items</th>
              <th>Payment</th>
              <th className="right">Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {sales.map((s) => (
              <tr key={s.id} className="clickable" onClick={() => openSale(s.id)}>
                                <td>
                  <strong>{s.invoice_no}</strong>
                  {s.customer_name && <div className="muted small">👤 {s.customer_name}</div>}
                </td>
                <td>{new Date(s.created_at).toLocaleString()}</td>
                <td className="right">{s.item_count}</td>
                                <td className="cap">
                  {[(s.methods || '').replace(/_/g, ' '), Number(s.credit_amount) > 0 ? 'credit' : ''].filter(Boolean).join(' + ')}
                </td>
                <td className="right">{fmt(toCents(s.total))}</td>
                <td><span className={`status ${s.status}`}>{s.status.replace('_', ' ')}</span></td>
              </tr>
            ))}
            {!loading && sales.length === 0 && !error && (
              <tr><td colSpan="6" className="empty">No sales found</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="pagination">
        <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>◀ Prev</button>
        <span>Page {page} of {totalPages}</span>
        <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>Next ▶</button>
      </div>

      {selected && (
        <div className="overlay" onClick={closeModal}>
          <div
            className={`modal tall ${refunding ? 'refund-modal' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            {refunding ? (
              <RefundDialog
                sale={selected}
                onClose={() => setRefunding(false)}
                onDone={(updated) => {
                  setSelected(updated);
                  setRefunding(false);
                  setReloadKey((k) => k + 1);
                }}
              />
            ) : (
              <>
                <Receipt sale={selected} />
                <div className="modal-actions">
                  <button className="secondary" onClick={() => window.print()}>🖨 Print</button>
                  {canRefund && isAdmin && (
                    <button className="secondary" onClick={() => setRefunding(true)}>
                      ↩ Refund
                    </button>
                  )}
                  <button className="secondary" onClick={closeModal}>Close</button>
                </div>
              </>
            )}
          </div>
          <PrintableReceipt sale={selected} />
        </div>
      )}
    </div>
  );
}