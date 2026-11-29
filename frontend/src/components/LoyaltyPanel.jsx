import { useState, useEffect } from 'react';
import { getCustomerLoyalty, adjustCustomerPoints } from '../api';
import { useAuth } from './AuthContext';

const PAGE_SIZE = 6;

const TYPE_LABELS = {
  earn: 'Earned',
  redeem: 'Used',
  refund_reversal: 'Refund (taken back)',
  refund_return: 'Refund (given back)',
  adjustment: 'Adjustment',
};

export default function LoyaltyPanel({ customerId, balance, onChanged }) {
    const { isAdmin } = useAuth();
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);

  const [adjusting, setAdjusting] = useState(false);
  const [points, setPoints] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getCustomerLoyalty(customerId, { page, limit: PAGE_SIZE }, controller.signal)
      .then((r) => {
        setRows(r.data);
        setTotalPages(r.totalPages);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [customerId, page, reloadKey]);

  const save = async () => {
    setError('');
    const n = parseInt(points, 10);
    if (!Number.isInteger(n) || n === 0) return setError('Enter points to add (e.g. 50) or remove (e.g. -50)');
    if (!note.trim()) return setError('Please give a reason');
    setBusy(true);
    try {
      await adjustCustomerPoints(customerId, { points: n, note });
      setAdjusting(false);
      setPoints('');
      setNote('');
      setPage(1);
      setReloadKey((k) => k + 1);
      onChanged();
    } catch (err) {
      setError(err.message || 'Could not adjust points');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="loyalty-panel">
      <div className="loyalty-head">
        <div>
          <div className="muted small">⭐ Loyalty points</div>
          <div className="big">{balance.toLocaleString()}</div>
        </div>
        {!adjusting && isAdmin && (
          <button className="chip" onClick={() => setAdjusting(true)}>＋ Adjust points</button>
        )}
      </div>

      {adjusting && (
        <div className="adjust-row">
          <input
            type="number"
            placeholder="+50 or -50"
            value={points}
            onChange={(e) => setPoints(e.target.value)}
          />
          <input
            placeholder="Reason (e.g. birthday bonus)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <button className="btn-primary" onClick={save} disabled={busy}>Save</button>
          <button className="chip" onClick={() => { setAdjusting(false); setError(''); }}>Cancel</button>
        </div>
      )}
      {error && <div className="error small">⚠️ {error}</div>}

      <table className="mini-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>What</th>
            <th>Details</th>
            <th className="right">Points</th>
            <th className="right">Balance</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td>{new Date(t.created_at).toLocaleDateString()}</td>
              <td>{TYPE_LABELS[t.type] || t.type}</td>
              <td className="small">{t.invoice_no ? <strong>{t.invoice_no}</strong> : null}{t.invoice_no && t.note ? ' · ' : ''}{t.note}</td>
              <td className={`right change ${t.points > 0 ? 'plus' : 'minus'}`}>
                {t.points > 0 ? '+' : ''}{t.points}
              </td>
              <td className="right">{t.balance_after}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr><td colSpan="5" className="empty">No points activity yet</td></tr>
          )}
        </tbody>
      </table>

      {totalPages > 1 && (
        <div className="pagination">
          <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>◀ Prev</button>
          <span>Page {page} of {totalPages}</span>
          <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>Next ▶</button>
        </div>
      )}
    </div>
  );
}