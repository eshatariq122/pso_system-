import { useState } from 'react';
import { recordCustomerPayment } from '../api';
import { fmt, toCents } from '../utils/money';

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'wallet', label: 'Wallet' },
];

// A customer pays back some (or all) of what they owe
export default function PaymentDialog({ customer, onClose, onDone }) {
  const owedCents = toCents(customer.balance_due);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const cents = toCents(amount || 0);
  const valid = cents > 0 && cents <= owedCents;

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await recordCustomerPayment(customer.id, { amount, method, note });
      onDone();
    } catch (err) {
      setError(err.message || 'Could not record the payment');
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal form-modal narrow">
        <h2>💵 Record payment</h2>
        <p className="muted">
          <strong>{customer.name}</strong> owes <span className="owes">{fmt(owedCents)}</span>
        </p>

        <label className="field">
          Amount received (Rs)
          <input
            type="number"
            min="0"
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            autoFocus
          />
        </label>
        <button className="link" onClick={() => setAmount(String(owedCents / 100))}>Full amount</button>

        <div className="methods" style={{ marginTop: 10 }}>
          {METHODS.map((m) => (
            <button
              key={m.value}
              className={method === m.value ? 'active' : ''}
              onClick={() => setMethod(m.value)}
            >
              {m.label}
            </button>
          ))}
        </div>

        <label className="field">
          Note (optional)
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Cheque no., who paid..." />
        </label>

        <div className="stock-preview">
          <span>Owes now: <strong>{fmt(owedCents)}</strong></span>
          <span>→</span>
          <span>After: <strong>{valid ? fmt(owedCents - cents) : '—'}</strong></span>
        </div>
        {cents > owedCents && <div className="error small">That is more than they owe</div>}
        {error && <div className="error">⚠️ {error}</div>}

        <div className="modal-actions">
          <button className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary grow" onClick={submit} disabled={!valid || busy}>
            {busy ? 'Saving...' : 'Record payment'}
          </button>
        </div>
      </div>
    </div>
  );
}