import { useState, useEffect } from 'react';
import { getSuppliers, getProducts, createPurchaseOrder } from '../api';
import useDebounce from '../hooks/useDebounce';
import { fmt, toCents } from '../utils/money';

export default function PurchaseOrderForm({ onClose, onCreated }) {
  const [suppliers, setSuppliers] = useState([]);
  const [supplierId, setSupplierId] = useState('');
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [lines, setLines] = useState([]); // { product, quantity, unit_cost }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const debouncedSearch = useDebounce(search, 250);

  useEffect(() => {
    getSuppliers({}).then(setSuppliers).catch(() => {});
  }, []);

  useEffect(() => {
    if (!debouncedSearch.trim()) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    getProducts({ search: debouncedSearch.trim(), page: 1, limit: 8 }, controller.signal)
      .then((r) => setResults(r.data))
      .catch(() => {});
    return () => controller.abort();
  }, [debouncedSearch]);

  const addLine = (product) => {
    if (!lines.some((l) => l.product.id === product.id)) {
      setLines([
        ...lines,
        {
          product,
          quantity: '1',
          unit_cost: product.cost_price === null ? '' : String(product.cost_price),
        },
      ]);
    }
    setSearch('');
    setResults([]);
  };

  const updateLine = (id, field, value) =>
    setLines(lines.map((l) => (l.product.id === id ? { ...l, [field]: value } : l)));

  const removeLine = (id) => setLines(lines.filter((l) => l.product.id !== id));

  const totalCents = lines.reduce(
    (n, l) => n + toCents(l.unit_cost || 0) * (parseInt(l.quantity, 10) || 0),
    0
  );

  const submit = async () => {
    setError('');
    if (!supplierId) return setError('Choose a supplier');
    if (lines.length === 0) return setError('Add at least one product');
    for (const l of lines) {
      const q = parseInt(l.quantity, 10);
      if (!Number.isInteger(q) || q <= 0) return setError(`Enter a quantity for ${l.product.brand_name}`);
      if (l.unit_cost === '' || Number(l.unit_cost) < 0) {
        return setError(`Enter the unit cost for ${l.product.brand_name}`);
      }
    }
    setBusy(true);
    try {
      const created = await createPurchaseOrder({
        supplier_id: Number(supplierId),
        notes,
        items: lines.map((l) => ({
          product_id: l.product.id,
          quantity: parseInt(l.quantity, 10),
          unit_cost: l.unit_cost,
        })),
      });
      onCreated(created);
    } catch (err) {
      setError(err.message || 'Could not create order');
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal po-modal">
        <h2>🧾 New purchase order</h2>

        <label className="field">
          Supplier *
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="">— choose supplier —</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          {suppliers.length === 0 && <span className="hint">No suppliers yet. Add one in the Suppliers tab first.</span>}
        </label>

        <label className="field" style={{ marginTop: 12 }}>
          Add products
          <input
            type="text"
            placeholder="🔍 Search medicine name or SKU..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>

        {results.length > 0 && (
          <div className="po-search-results">
            {results.map((p) => (
              <button key={p.id} className="result" onClick={() => addLine(p)}>
                <div>
                  <strong>{p.brand_name}</strong>
                  <div className="muted small">
                    {[p.generic_name, p.pack_size].filter(Boolean).join(' · ') || '—'}
                  </div>
                </div>
                <div className="right small muted">{p.stock_quantity} in stock</div>
              </button>
            ))}
          </div>
        )}

        <table className="mini-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>Qty</th>
              <th>Unit cost (Rs)</th>
              <th className="right">Line total</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.product.id}>
                <td>
                  {l.product.brand_name}
                  <div className="muted small">{l.product.pack_size || ''}</div>
                </td>
                <td>
                  <input
                    type="number"
                    min="1"
                    value={l.quantity}
                    onChange={(e) => updateLine(l.product.id, 'quantity', e.target.value)}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={l.unit_cost}
                    onChange={(e) => updateLine(l.product.id, 'unit_cost', e.target.value)}
                  />
                </td>
                <td className="right">
                  {fmt(toCents(l.unit_cost || 0) * (parseInt(l.quantity, 10) || 0))}
                </td>
                <td className="right">
                  <button className="remove" onClick={() => removeLine(l.product.id)}>✕</button>
                </td>
              </tr>
            ))}
            {lines.length === 0 && (
              <tr><td colSpan="5" className="empty">Search above and click a medicine to add it</td></tr>
            )}
          </tbody>
        </table>

        <label className="field" style={{ marginTop: 12 }}>
          Notes (optional)
          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>

        <div className="sum-row total">
          <span>Order total</span>
          <span>{fmt(totalCents)}</span>
        </div>

        {error && <div className="error">⚠️ {error}</div>}

        <div className="modal-actions">
          <button className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary grow" onClick={submit} disabled={busy}>
            {busy ? 'Saving...' : 'Create purchase order'}
          </button>
        </div>
      </div>
    </div>
  );
}