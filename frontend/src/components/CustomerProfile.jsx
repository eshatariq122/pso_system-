import { useState, useEffect } from 'react';
import { getCustomer, getSales, getSale } from '../api';
import { fmt, toCents } from '../utils/money';
import Receipt, { PrintableReceipt } from './Receipt';
import LoyaltyPanel from './LoyaltyPanel';
import CreditPanel from './CreditPanel';
import { useAuth } from './AuthContext';

const PAGE_SIZE = 8;
const dateOnly = (v) => (v ? new Date(v).toLocaleDateString() : '—');

export default function CustomerProfile({ id, onClose, onEdit }) {
    const { isAdmin } = useAuth();
  const [customer, setCustomer] = useState(null);
  const [error, setError] = useState('');
  const [sales, setSales] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [receipt, setReceipt] = useState(null);
    const [reload, setReload] = useState(0);

  useEffect(() => {
    getCustomer(id)
      .then(setCustomer)
      .catch((err) => setError(err.message || 'Could not load customer'));
    }, [id, reload]);

  useEffect(() => {
    const controller = new AbortController();
    getSales({ customerId: id, page, limit: PAGE_SIZE }, controller.signal)
      .then((r) => {
        setSales(r.data);
        setTotalPages(r.totalPages);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [id, page]);

  const openReceipt = async (saleId) => {
    try {
      setReceipt(await getSale(saleId));
    } catch (err) {
      setError(err.message || 'Could not open receipt');
    }
  };

  if (!customer) {
    return (
      <div className="overlay" onClick={onClose}>
        <div className="modal" onClick={(e) => e.stopPropagation()}>
          {error ? <div className="error">⚠️ {error}</div> : <p className="muted">Loading...</p>}
          <button className="secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    );
  }

  const st = customer.stats;

  return (
    <>
      <div className="overlay" onClick={onClose}>
        <div className="modal profile-modal" onClick={(e) => e.stopPropagation()}>
          <div className="profile-head">
            <div>
              <h2>
                {customer.name}
                {customer.membership === 'vip' && <span className="badge vip">⭐ VIP</span>}
              </h2>
              <div className="muted small">
                {customer.customer_no} · customer since {dateOnly(customer.created_at)}
              </div>
              <div className="small" style={{ marginTop: 6 }}>
                {[customer.phone, customer.email, customer.address].filter(Boolean).join(' · ') || 'No contact details'}
              </div>
              {Number(customer.discount_percent) > 0 && (
                <div className="small">Automatic discount: <strong>{Number(customer.discount_percent)}%</strong></div>
              )}
              {customer.notes && <div className="small muted">📝 {customer.notes}</div>}
            </div>
           {isAdmin && <button className="chip" onClick={() => onEdit(customer)}>✏️ Edit</button>}
          </div>

          <div className="cards three">
            <div className="card">
              <div className="muted small">Total spent (after refunds)</div>
              <div className="big">{fmt(toCents(st.total_spent))}</div>
            </div>
            <div className="card">
              <div className="muted small">Orders</div>
              <div className="big">{st.orders}</div>
              <div className="muted small">{st.orders_30d} in 30 days · {st.orders_90d} in 90 days</div>
            </div>
            <div className="card">
              <div className="muted small">Average order</div>
              <div className="big">{fmt(toCents(st.average_order))}</div>
            </div>
            <div className="card">
              <div className="muted small">Last purchase</div>
              <div className="big">{dateOnly(st.last_purchase)}</div>
            </div>
            <div className="card">
              <div className="muted small">Buys roughly</div>
              <div className="big">
                {st.avg_days_between === null ? '—' : `every ${st.avg_days_between} days`}
              </div>
              {st.avg_days_between === null && <div className="muted small">needs 2+ purchases</div>}
            </div>
            <div className="card">
              <div className="muted small">First purchase</div>
              <div className="big">{dateOnly(st.first_purchase)}</div>
            </div>
          </div>

                  <LoyaltyPanel
            customerId={customer.id}
            balance={customer.loyalty_points}
            onChanged={() => setReload((k) => k + 1)}
          />

          
          <CreditPanel
            customerId={customer.id}
            customerName={customer.name}
            onChanged={() => setReload((k) => k + 1)}
          />


          <h3 className="section-title">Purchase history</h3>
          <table className="mini-table">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Date</th>
                <th className="right">Items</th>
                <th className="right">Total</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {sales.map((s) => (
                <tr key={s.id} className="clickable" onClick={() => openReceipt(s.id)}>
                  <td><strong>{s.invoice_no}</strong></td>
                  <td>{new Date(s.created_at).toLocaleString()}</td>
                  <td className="right">{s.item_count}</td>
                  <td className="right">{fmt(toCents(s.total))}</td>
                  <td><span className={`status ${s.status}`}>{s.status.replace('_', ' ')}</span></td>
                </tr>
              ))}
              {sales.length === 0 && (
                <tr><td colSpan="5" className="empty">No purchases yet</td></tr>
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

          <div className="modal-actions">
            <button className="secondary" onClick={onClose}>Close</button>
          </div>
        </div>
      </div>

      {receipt && (
        <div className="overlay" onClick={() => setReceipt(null)}>
          <div className="modal tall" onClick={(e) => e.stopPropagation()}>
            <Receipt sale={receipt} />
            <div className="modal-actions">
              <button className="secondary" onClick={() => window.print()}>🖨 Print</button>
              <button className="secondary" onClick={() => setReceipt(null)}>Close</button>
            </div>
          </div>
          <PrintableReceipt sale={receipt} />
        </div>
      )}
    </>
  );
}