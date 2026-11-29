import { useState } from 'react';
import { refundSale } from '../api';
import { fmt, toCents } from '../utils/money';

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'wallet', label: 'Wallet' },
];

const REASONS = [
  'Customer changed mind',
  'Wrong item given',
  'Damaged / defective',
  'Expired product',
  'Prescription changed',
];

export default function RefundDialog({ sale, onClose, onDone }) {
  const [qtys, setQtys] = useState({}); // sale_item_id -> quantity to return
  const [restock, setRestock] = useState({}); // sale_item_id -> put back on shelf? (default yes)
  const [method, setMethod] = useState('cash');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Same formula the server uses, so the preview matches what is paid back
  const rows = sale.items.map((item) => {
    const remaining = item.quantity - item.returned_quantity;
    const qty = Math.min(Number(qtys[item.id] || 0), remaining);
    let amount = 0;
    if (qty > 0) {
      const lineTotal = toCents(item.line_total);
      amount =
        qty === remaining
          ? Math.max(0, lineTotal - toCents(item.refunded_amount))
          : Math.round((lineTotal * qty) / item.quantity);
    }
    return { item, remaining, qty, amount };
  });

  const totalCents = rows.reduce((n, r) => n + r.amount, 0);
  const hasSelection = rows.some((r) => r.qty > 0);
  
  // for a credit sale, the refund first reduces what the customer still owes
  const outstandingCents = Math.max(0, toCents(sale.credit_amount || 0) - toCents(sale.credit_settled || 0));
  const creditOffsetCents = Math.min(totalCents, outstandingCents);

  const setQty = (id, value, remaining) => {
    const n = Math.max(0, Math.min(parseInt(value, 10) || 0, remaining));
    setQtys({ ...qtys, [id]: n });
  };

  const returnAll = () => {
    const all = {};
    rows.forEach((r) => {
      all[r.item.id] = r.remaining;
    });
    setQtys(all);
  };

  const submit = async () => {
    if (!window.confirm(`Refund ${fmt(totalCents)} via ${method.replace('_', ' ')}?`)) return;
    setBusy(true);
    setError('');
    try {
      const updated = await refundSale(sale.id, {
        method,
        reason,
        items: rows
          .filter((r) => r.qty > 0)
          .map((r) => ({
            sale_item_id: r.item.id,
            quantity: r.qty,
            restock: restock[r.item.id] !== false,
          })),
      });
      onDone(updated);
    } catch (err) {
      setError(err.message || 'Refund failed');
      setBusy(false);
    }
  };

  return (
    <div className="refund">
      <h2>↩ Return / Refund</h2>
      <p className="muted">{sale.invoice_no}</p>

      <div className="refund-top">
        <span className="muted small">Choose how many units come back</span>
        <button className="link" onClick={returnAll}>Return everything</button>
      </div>

      <table className="refund-table">
        <thead>
          <tr>
            <th>Item</th>
            <th className="right">Can return</th>
            <th className="right">Qty</th>
            <th className="right">Back to shelf</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ item, remaining, qty }) => (
            <tr key={item.id}>
              <td>
                {item.product_name}
                <div className="muted small">
                  sold {item.quantity}
                  {item.returned_quantity > 0 && ` · already returned ${item.returned_quantity}`}
                </div>
              </td>
              <td className="right">{remaining}</td>
              <td className="right">
                <input
                  type="number"
                  min="0"
                  max={remaining}
                  value={qty}
                  disabled={remaining === 0}
                  onChange={(e) => setQty(item.id, e.target.value, remaining)}
                />
              </td>
              <td className="right">
                <input
                  type="checkbox"
                  checked={restock[item.id] !== false}
                  disabled={remaining === 0}
                  onChange={(e) => setRestock({ ...restock, [item.id]: e.target.checked })}
                  title="Untick if damaged or expired"
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">
        Untick “Back to shelf” for damaged or expired medicines so they don’t return to stock.
      </p>

      <div className="refund-fields">
        <label>Refund via</label>
        <select value={method} onChange={(e) => setMethod(e.target.value)}>
          {METHODS.map((m) => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      </div>
      <div className="refund-fields">
        <label>Reason</label>
        <input
          list="refund-reasons"
          placeholder="Optional"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        <datalist id="refund-reasons">
          {REASONS.map((r) => <option key={r} value={r} />)}
        </datalist>
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      <div className="sum-row total">
        <span>Refund total</span>
        <span>{fmt(totalCents)}</span>
      </div>

            {creditOffsetCents > 0 && (
        <div className="notice">
          {fmt(creditOffsetCents)} of this refund reduces what the customer still owes.
          {totalCents - creditOffsetCents > 0
            ? ` Pay back ${fmt(totalCents - creditOffsetCents)}.`
            : ' Nothing to pay back in cash.'}
        </div>
      )}

      <div className="modal-actions">
        <button className="secondary" onClick={onClose} disabled={busy}>Back</button>
        <button className="pay refund-btn" onClick={submit} disabled={!hasSelection || busy}>
          {busy ? 'Processing...' : 'Process refund'}
        </button>
      </div>
    </div>
  );
}