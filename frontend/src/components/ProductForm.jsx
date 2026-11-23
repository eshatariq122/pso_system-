import { useState } from 'react';
import { createProduct, updateProduct, createCategory } from '../api';

const EMPTY = {
  brand_name: '',
  generic_name: '',
  manufacturer: '',
  pack_size: '',
  category_id: '',
  barcode: '',
  mrp: '',
  selling_price: '',
  cost_price: '',
  tax_rate: '0',
  stock_quantity: '0',
  min_stock_level: '10',
  requires_prescription: false,
};

const text = (x) => (x === null || x === undefined ? '' : String(x));

function fromProduct(p) {
  return {
    brand_name: text(p.brand_name),
    generic_name: text(p.generic_name),
    manufacturer: text(p.manufacturer),
    pack_size: text(p.pack_size),
    category_id: text(p.category_id),
    barcode: text(p.barcode),
    mrp: text(p.mrp),
    selling_price: text(p.selling_price),
    cost_price: text(p.cost_price),
    tax_rate: text(p.tax_rate),
    stock_quantity: text(p.stock_quantity),
    min_stock_level: text(p.min_stock_level),
    requires_prescription: !!p.requires_prescription,
  };
}

export default function ProductForm({ product, categories, onClose, onSaved, onCategoryAdded }) {
  const isEdit = !!product;
  const [form, setForm] = useState(isEdit ? fromProduct(product) : EMPTY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (field) => (e) =>
    setForm({
      ...form,
      [field]: e.target.type === 'checkbox' ? e.target.checked : e.target.value,
    });

  const addCategory = async () => {
    const name = window.prompt('New category name:');
    if (!name || !name.trim()) return;
    try {
      const created = await createCategory(name.trim());
      onCategoryAdded(created);
      setForm((f) => ({ ...f, category_id: String(created.id) }));
    } catch (err) {
      setError(err.message || 'Could not add category');
    }
  };

  const costTooHigh =
    form.cost_price !== '' &&
    form.selling_price !== '' &&
    Number(form.cost_price) > Number(form.selling_price);

  const submit = async () => {
    setError('');
    if (!form.brand_name.trim()) return setError('Product name is required');
    if (form.selling_price === '' || Number(form.selling_price) < 0) {
      return setError('Selling price is required (use 0 if not priced yet)');
    }
    for (const f of ['mrp', 'cost_price', 'tax_rate', 'stock_quantity', 'min_stock_level']) {
      if (form[f] !== '' && Number(form[f]) < 0) return setError('Numbers cannot be negative');
    }

    const payload = {
      brand_name: form.brand_name.trim(),
      generic_name: form.generic_name.trim(),
      manufacturer: form.manufacturer.trim(),
      pack_size: form.pack_size.trim(),
      category_id: form.category_id,
      barcode: form.barcode.trim(),
      mrp: form.mrp,
      selling_price: form.selling_price,
      cost_price: form.cost_price,
      tax_rate: form.tax_rate || '0',
      min_stock_level: form.min_stock_level || '10',
      requires_prescription: form.requires_prescription,
    };
    // Stock is only set when creating. Later changes go through stock adjustments (next step)
    if (!isEdit) payload.stock_quantity = form.stock_quantity || '0';

    setBusy(true);
    try {
      const saved = isEdit ? await updateProduct(product.id, payload) : await createProduct(payload);
      onSaved(saved);
    } catch (err) {
      setError(err.message || 'Could not save product');
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal form-modal">
        <h2>{isEdit ? '✏️ Edit product' : '➕ Add product'}</h2>
        {isEdit && <p className="muted">{product.sku}</p>}

        <div className="form-grid">
          <label className="field full">
            Product name *
            <input value={form.brand_name} onChange={set('brand_name')} autoFocus />
          </label>

          <label className="field">
            Generic name
            <input value={form.generic_name} onChange={set('generic_name')} />
          </label>
          <label className="field">
            Manufacturer
            <input value={form.manufacturer} onChange={set('manufacturer')} />
          </label>

          <label className="field">
            Pack size
            <input value={form.pack_size} onChange={set('pack_size')} placeholder="e.g. 10x10's" />
          </label>
          <label className="field">
            Barcode
            <input value={form.barcode} onChange={set('barcode')} placeholder="Scan or type" />
          </label>

          <div className="field full">
            Category
            <div className="field-row">
              <select value={form.category_id} onChange={set('category_id')}>
                <option value="">— none —</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <button type="button" className="chip" onClick={addCategory}>＋ New</button>
            </div>
          </div>

          <label className="field">
            Selling price (Rs) *
            <input type="number" min="0" step="0.01" value={form.selling_price} onChange={set('selling_price')} />
          </label>
          <label className="field">
            Cost price (Rs)
            <input type="number" min="0" step="0.01" value={form.cost_price} onChange={set('cost_price')} />
          </label>

          <label className="field">
            MRP (printed price)
            <input type="number" min="0" step="0.01" value={form.mrp} onChange={set('mrp')} />
          </label>
          <label className="field">
            Tax (%)
            <input type="number" min="0" step="0.01" value={form.tax_rate} onChange={set('tax_rate')} />
          </label>

          <label className="field">
            Stock quantity
            <input
              type="number"
              min="0"
              value={form.stock_quantity}
              onChange={set('stock_quantity')}
              disabled={isEdit}
            />
            {isEdit && <span className="hint">Changed through stock adjustments (coming next)</span>}
          </label>
          <label className="field">
            Low-stock alert at
            <input type="number" min="0" value={form.min_stock_level} onChange={set('min_stock_level')} />
          </label>

          <label className="check full-row">
            <input
              type="checkbox"
              checked={form.requires_prescription}
              onChange={set('requires_prescription')}
            />
            Requires prescription (Rx)
          </label>
        </div>

        {costTooHigh && (
          <div className="warn">Cost price is higher than the selling price. You would lose money on each sale.</div>
        )}
        {error && <div className="error">⚠️ {error}</div>}

        <div className="modal-actions">
          <button className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary grow" onClick={submit} disabled={busy}>
            {busy ? 'Saving...' : isEdit ? 'Save changes' : 'Add product'}
          </button>
        </div>
      </div>
    </div>
  );
}