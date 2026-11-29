import { useState, useEffect } from 'react';
import { getCustomerCredit } from '../api';
import { fmt, toCents } from '../utils/money';
import PaymentDialog from './PaymentDialog';

const PAGE_SIZE = 6;

const TYPE_LABELS = {
  sale: 'Sale on account',
  payment: 'Payment received',
  refund: 'Refund',
};

// Shown inside a customer's profile: what they owe, unpaid invoices, and their account statement
export default function CreditPanel({ customerId, customerName, onChanged }) {
  const [info, setInfo] = useState(null);
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    getCustomerCredit(customerId, { page, limit: PAGE_SIZE }, controller.signal)
      .then(setInfo)
      .catch(() => {});
    return () => controller.abort();
  }, [customerId, page, reloadKey]);

  if (!info) return null;

  const owed = Number(info.balance_due);
  const limit = Number(info.credit_limit);

  // nothing to show for customers who never used credit
  if (limit <= 0 && owed <= 0 && info.total === 0) {
    return (
      <div className="credit-panel">
        <div className="muted small">🧾 Credit account</div>
        <div className="small">No credit allowed. Set a credit limit (Edit) to let this customer buy now and pay later.</div>
      </div>
    );
  }

  const daysOld = (d) => Math.floor((Date.now() - new Date(d).getTime()) / 86400000);

  return (
    <div className="credit-panel">
      <div className="credit-head">
        <div>
          <div className="muted small">🧾 Owes</div>
          <div className={`big ${owed > 0 ? 'owes' : ''}`}>{fmt(toCents(owed))}</div>
          <div className="muted small">
            Credit limit {fmt(toCents(limit))} · available {fmt(Math.max(0, toCents(limit) - toCents(owed)))}
          </div>
        </div>
        {owed > 0 && (
          <button className="btn-primary" onClick={() => setPaying(true)}>💵 Record payment</button>
        )}
      </div>

      {info.unpaid.length > 0 && (
        <>
          <div className="muted small" style={{ marginTop: 10 }}>Unpaid invoices (oldest first)</div>
          <table className="mini-table">
            <tbody>
              {info.unpaid.map((u) => (
                <tr key={u.id}>
                  <td><strong>{u.invoice_no}</strong></td>
                  <td>{new Date(u.created_at).toLocaleDateString()}</td>
                  <td>
                    <span className={`exp ${daysOld(u.created_at) > 30 ? 'expired' : 'soon'}`}>
                      {daysOld(u.created_at)} days
                    </span>
                  </td>
                  <td className="right">{fmt(toCents(u.due))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <div className="muted small" style={{ marginTop: 10 }}>Account statement</div>
      <table className="mini-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>What</th>
            <th>Details</th>
            <th className="right">Amount</th>
            <th className="right">Owes after</th>
          </tr>
        </thead>
        <tbody>
          {info.data.map((t) => (
            <tr key={t.id}>
              <td>{new Date(t.created_at).toLocaleDateString()}</td>
              <td>{TYPE_LABELS[t.type] || t.type}</td>
              <td className="small">
                {t.invoice_no ? <strong>{t.invoice_no}</strong> : null}
                {t.invoice_no && (t.method || t.note) ? ' · ' : ''}
                {[t.method ? t.method.replace('_', ' ') : null, t.note].filter(Boolean).join(' · ')}
              </td>
              <td className={`right change ${Number(t.amount) > 0 ? 'minus' : 'plus'}`}>
                {Number(t.amount) > 0 ? '+' : '−'} {fmt(Math.abs(toCents(t.amount)))}
              </td>
              <td className="right">{fmt(toCents(t.balance_after))}</td>
            </tr>
          ))}
          {info.data.length === 0 && (
            <tr><td colSpan="5" className="empty">No credit activity yet</td></tr>
          )}
        </tbody>
      </table>

      {info.totalPages > 1 && (
        <div className="pagination">
          <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>◀ Prev</button>
          <span>Page {page} of {info.totalPages}</span>
          <button onClick={() => setPage((p) => p + 1)} disabled={page >= info.totalPages}>Next ▶</button>
        </div>
      )}

      {paying && (
        <PaymentDialog
          customer={{ id: customerId, name: customerName, balance_due: info.balance_due }}
          onClose={() => setPaying(false)}
          onDone={() => {
            setPaying(false);
            setPage(1);
            setReloadKey((k) => k + 1);
            onChanged();
          }}
        />
      )}
    </div>
  );
}