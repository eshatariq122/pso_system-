import { useState } from 'react';
import { adjustStock } from '../api';

const MODES = [
  { id: 'add', label: '➕ Add' },
  { id: 'remove', label: '➖ Remove' },
  { id: 'set', label: '🧮 Set count' },
];

const REASONS = {
  add: ['Stock received', 'Found during recount', 'Resellable customer return', 'Other'],
  remove: ['Damaged', 'Expired', 'Lost or stolen', 'Used as sample', 'Other'],
  set: ['Stock count (stocktake)', 'Correction', 'Other'],
};

export default function StockAdjustDialog({ product, onClose, onDone }) {
  const current = product.stock_quantity;
  const [mode, setMode] = useState('add');
  const [qty, setQty] = useState('');
  const [reasonChoice, setReasonChoice] = useState(REASONS.add[0]);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const changeMode = (m) => {
    setMode(m);
    setReasonChoice(REASONS[m][0]);
    setError('');
  };

  const n = qty === '' ? null : parseInt(qty, 10);
  const valid = n !== null && Number.isInteger(n) && n >= 0 && (mode === 'set' || n > 0);
  const newStock = !valid ? null : mode === 'add' ? current + n : mode === 'remove' ? current - n : n;
  const tooMuch = newStock !== null && newStock < 0;
  const needsNote = reasonChoice === 'Other';
  const reason = [reasonChoice, note.trim()].filter(Boolean).join(': ');
  const canSubmit =
    valid && !tooMuch && newStock !== current && (!needsNote || note.trim() !== '') && !busy;

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await adjustStock({ product_id: product.id, mode, quantity: n, reason });
      onDone();
    } catch (err) {
      setError(err.message || 'Could not adjust stock');
      setBusy(false);
    }
  };

  const diff = newStock === null ? 0 : newStock - current;

  return (
    <div className="overlay">
      <div className="modal form-modal narrow">
        <h2>📦 Adjust stock</h2>
        <p className="muted">
          <strong>{product.brand_name}</strong> · {product.sku}
        </p>

        <div className="mode-tabs">
          {MODES.map((m) => (
            <button
              key={m.id}
              className={mode === m.id ? 'active' : ''}
              onClick={() => changeMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        <label className="field">
          {mode === 'set' ? 'Counted quantity (what is actually on the shelf)' : 'Quantity'}
          <input
            type="number"
            min="0"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            autoFocus
          />
        </label>

        <label className="field">
          Reason
          <select value={reasonChoice} onChange={(e) => setReasonChoice(e.target.value)}>
            {REASONS[mode].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>

        <label className="field">
          Note {needsNote ? '(required)' : '(optional)'}
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>

        <div className={`stock-preview ${tooMuch ? 'bad' : ''}`}>
          <span>Current stock: <strong>{current}</strong></span>
          <span>→</span>
          <span>
            New stock: <strong>{newStock === null ? '—' : newStock}</strong>
            {newStock !== null && diff !== 0 && !tooMuch && (
              <em className={diff > 0 ? 'plus' : 'minus'}> ({diff > 0 ? '+' : ''}{diff})</em>
            )}
          </span>
        </div>
        {tooMuch && <div className="error small">You only have {current} in stock</div>}
        {error && <div className="error">⚠️ {error}</div>}

        <div className="modal-actions">
          <button className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary grow" onClick={submit} disabled={!canSubmit}>
            {busy ? 'Saving...' : 'Save adjustment'}
          </button>
        </div>
      </div>
    </div>
  );
}