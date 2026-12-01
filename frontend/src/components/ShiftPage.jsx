import { useState, useEffect } from 'react';
import { getCurrentShift, openShift, closeShift, getShifts, getShift, getUsers } from '../api';
import { fmt, toCents } from '../utils/money';
import { useAuth } from './AuthContext';

const money = (v) => fmt(toCents(v));
const when = (v) => (v ? new Date(v).toLocaleString() : '—');

// what happened during a shift, and how much cash should be in the drawer
function SummaryGrid({ shift, summary }) {
  const rows = [
    ['Starting cash', money(shift.opening_cash)],
    [`Sales (${summary.sales_count})`, money(summary.sales_total)],
    ['Cash received for sales', money(summary.sales_by_method.cash)],
    ['Change given back', `− ${money(summary.change_given)}`],
    ['Card', money(summary.sales_by_method.card)],
    ['Bank transfer', money(summary.sales_by_method.bank_transfer)],
    ['Wallet', money(summary.sales_by_method.wallet)],
    ['Put on credit (not paid yet)', money(summary.credit_total)],
    ['Cash received from customers who owed money', money(summary.customer_payments.cash)],
    [`Refunds (${summary.refund_count})`, money(summary.refunds_total)],
    ['Refunds paid out in cash', `− ${money(summary.refunds_cash)}`],
  ];
  return (
    <div className="shift-summary">
      {rows.map(([label, value]) => (
        <div className="sum-row" key={label}>
          <span>{label}</span>
          <span>{value}</span>
        </div>
      ))}
      <div className="sum-row total">
        <span>Cash that should be in the drawer</span>
        <span>{money(summary.expected_cash)}</span>
      </div>
    </div>
  );
}

function DifferenceBadge({ value }) {
  const n = Number(value);
  if (n === 0) return <span className="status active">Balanced</span>;
  return (
    <span className={`status ${n > 0 ? 'expired' : 'off'}`}>
      {n > 0 ? 'Over' : 'Short'} {money(Math.abs(n))}
    </span>
  );
}

// a past shift
function ShiftDetail({ id, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getShift(id)
      .then(setData)
      .catch((err) => setError(err.message || 'Could not load the shift'));
  }, [id]);

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal form-modal" onClick={(e) => e.stopPropagation()}>
        {!data ? (
          error ? <div className="error">⚠️ {error}</div> : <p className="muted">Loading...</p>
        ) : (
          <>
            <h2>Shift #{data.shift.id} · {data.shift.full_name}</h2>
            <p className="muted small">
              {when(data.shift.opened_at)} → {data.shift.closed_at ? when(data.shift.closed_at) : 'still open'}
            </p>
            <SummaryGrid shift={data.shift} summary={data.summary} />
            {data.shift.status === 'closed' && (
              <div className="shift-result">
                <div className="sum-row"><span>Counted</span><strong>{money(data.shift.counted_cash)}</strong></div>
                <div className="sum-row"><span>Difference</span><DifferenceBadge value={data.shift.difference} /></div>
                {data.shift.notes && <p className="small">📝 {data.shift.notes}</p>}
              </div>
            )}
          </>
        )}
        <div className="modal-actions">
          <button className="secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

export default function ShiftPage() {
  const { isAdmin } = useAuth();
  const [current, setCurrent] = useState(undefined); // undefined = loading
  const [openingCash, setOpeningCash] = useState('');
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const [closing, setClosing] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [history, setHistory] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [users, setUsers] = useState([]);
  const [userId, setUserId] = useState('');
  const [detailId, setDetailId] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    getCurrentShift()
      .then(setCurrent)
      .catch((err) => setError(err.message || 'Could not load your shift'));
  }, [reloadKey]);

  useEffect(() => {
    if (isAdmin) getUsers().then(setUsers).catch(() => {});
  }, [isAdmin]);

  useEffect(() => {
    const controller = new AbortController();
    getShifts({ userId, page, limit: 10 }, controller.signal)
      .then((r) => {
        setHistory(r.data);
        setTotalPages(r.totalPages);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [userId, page, reloadKey]);

  const open = async () => {
    setBusy(true);
    setError('');
    try {
      await openShift(openingCash);
      setOpeningCash('');
      setResult(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err.message || 'Could not open the shift');
    } finally {
      setBusy(false);
    }
  };

  const close = async () => {
    if (!window.confirm('Close this shift? You will not be able to change it afterwards.')) return;
    setBusy(true);
    setError('');
    try {
      const r = await closeShift(current.shift.id, { counted_cash: counted, notes });
      setResult(r);
      setClosing(false);
      setCounted('');
      setNotes('');
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err.message || 'Could not close the shift');
    } finally {
      setBusy(false);
    }
  };

  const expected = current?.summary ? toCents(current.summary.expected_cash) : 0;
  const diffCents = counted === '' ? null : toCents(counted) - expected;

  return (
    <div className="page">
      <header className="topbar">
        <h1>🧰 Shift (cash drawer)</h1>
      </header>

      {error && <div className="error">⚠️ {error}</div>}

      {/* ---------- a shift that was just closed ---------- */}
      {result && (
        <div className="shift-card">
          <h2>✅ Shift closed</h2>
          <div className="sum-row"><span>Should have been in the drawer</span><span>{money(result.shift.expected_cash)}</span></div>
          <div className="sum-row"><span>You counted</span><strong>{money(result.shift.counted_cash)}</strong></div>
          <div className="sum-row total"><span>Result</span><DifferenceBadge value={result.shift.difference} /></div>
          <p className="muted small">Hand the cash and this result to the owner. Thank you!</p>
        </div>
      )}

      {/* ---------- no open shift ---------- */}
      {current && !current.shift && (
        <div className="shift-card">
          <h2>Start your shift</h2>
          <p className="muted">Count the cash in the drawer and enter it. Everything you sell is tracked against it.</p>
          <label className="field">
            Starting cash in the drawer (Rs)
            <input
              type="number"
              min="0"
              step="0.01"
              value={openingCash}
              onChange={(e) => setOpeningCash(e.target.value)}
              placeholder="e.g. 5000"
            />
          </label>
          <button className="pay" onClick={open} disabled={busy || openingCash === ''}>
            {busy ? 'Opening...' : 'Open shift'}
          </button>
        </div>
      )}

      {/* ---------- an open shift ---------- */}
      {current && current.shift && (
        <div className="shift-card">
          <div className="shift-head">
            <div>
              <h2>🟢 Shift open</h2>
              <div className="muted small">since {when(current.shift.opened_at)}</div>
            </div>
            {!closing && (
              <button className="btn-primary" onClick={() => setClosing(true)}>Close shift</button>
            )}
          </div>

          <SummaryGrid shift={current.shift} summary={current.summary} />

          {closing && (
            <div className="close-box">
              <h3>Count the cash and close</h3>
              <label className="field">
                Cash you counted in the drawer (Rs)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={counted}
                  onChange={(e) => setCounted(e.target.value)}
                  autoFocus
                />
              </label>
              {diffCents !== null && (
                <div className={`stock-preview ${diffCents === 0 ? '' : 'bad'}`}>
                  <span>Should be: <strong>{fmt(expected)}</strong></span>
                  <span>
                    {diffCents === 0 ? '✅ Balanced' : diffCents > 0 ? `Over by ${fmt(diffCents)}` : `Short by ${fmt(-diffCents)}`}
                  </span>
                </div>
              )}
              <label className="field">
                Note (optional){diffCents ? ' — explain any difference' : ''}
                <input value={notes} onChange={(e) => setNotes(e.target.value)} />
              </label>
              <div className="modal-actions">
                <button className="secondary" onClick={() => setClosing(false)} disabled={busy}>Cancel</button>
                <button className="btn-primary grow" onClick={close} disabled={busy || counted === ''}>
                  {busy ? 'Closing...' : 'Close shift'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ---------- history ---------- */}
      <h3 className="section-title">{isAdmin ? 'All shifts' : 'My past shifts'}</h3>
      {isAdmin && (
        <div className="filters">
          <select value={userId} onChange={(e) => { setUserId(e.target.value); setPage(1); }}>
            <option value="">Everyone</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.full_name}</option>
            ))}
          </select>
        </div>
      )}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Opened</th>
              {isAdmin && <th>Cashier</th>}
              <th>Closed</th>
              <th className="right">Sales</th>
              <th className="right">Should have</th>
              <th className="right">Counted</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {history.map((s) => (
              <tr key={s.id} className="clickable" onClick={() => setDetailId(s.id)}>
                <td>{when(s.opened_at)}</td>
                {isAdmin && <td>{s.full_name}</td>}
                <td>{s.status === 'open' ? <span className="status active">Open</span> : when(s.closed_at)}</td>
                <td className="right">{s.sales_count} · {money(s.sales_total)}</td>
                <td className="right">{s.status === 'closed' ? money(s.expected_cash) : '—'}</td>
                <td className="right">{s.status === 'closed' ? money(s.counted_cash) : '—'}</td>
                <td>{s.status === 'closed' ? <DifferenceBadge value={s.difference} /> : '—'}</td>
              </tr>
            ))}
            {history.length === 0 && (
              <tr><td colSpan={isAdmin ? 7 : 6} className="empty">No shifts yet</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="pagination">
        <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>◀ Prev</button>
        <span>Page {page} of {totalPages}</span>
        <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>Next ▶</button>
      </div>

      {detailId && <ShiftDetail id={detailId} onClose={() => setDetailId(null)} />}
    </div>
  );
}