import { useState } from 'react';
import { createCustomer, updateCustomer } from '../api';
import { useAuth } from './AuthContext';

const EMPTY = {
  name: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
  membership: 'regular',
  discount_percent: '0',
    credit_limit: '0',
};

export default function CustomerForm({ customer, onClose, onSaved }) {
     const { isAdmin } = useAuth();
  const isEdit = !!customer;
  const [form, setForm] = useState(
    isEdit
      ? {
          name: customer.name || '',
          phone: customer.phone || '',
          email: customer.email || '',
          address: customer.address || '',
          notes: customer.notes || '',
          membership: customer.membership || 'regular',
          discount_percent: String(Number(customer.discount_percent || 0)),
                    credit_limit: String(Number(customer.credit_limit || 0)),
        }
      : EMPTY
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  const submit = async () => {
    setError('');
    if (!form.name.trim()) return setError('Customer name is required');
    const d = Number(form.discount_percent || 0);
    if (Number.isNaN(d) || d < 0 || d > 100) return setError('Discount must be between 0 and 100');
    setBusy(true);
    try {
      const saved = isEdit ? await updateCustomer(customer.id, form) : await createCustomer(form);
      onSaved(saved);
    } catch (err) {
      setError(err.message || 'Could not save customer');
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal form-modal narrow">
        <h2>{isEdit ? '✏️ Edit customer' : '➕ New customer'}</h2>
        {isEdit && <p className="muted">{customer.customer_no}</p>}

        <label className="field">
          Full name *
          <input value={form.name} onChange={set('name')} autoFocus />
        </label>
        <label className="field">
          Phone
          <input value={form.phone} onChange={set('phone')} placeholder="Used to find the customer at the counter" />
        </label>
        <label className="field">
          Email
          <input type="email" value={form.email} onChange={set('email')} />
        </label>
        <label className="field">
          Address
          <input value={form.address} onChange={set('address')} />
        </label>

                {isAdmin && (
          <>
            <div className="form-grid" style={{ marginTop: 12 }}>
              <label className="field">
                Membership
                <select value={form.membership} onChange={set('membership')}>
                  <option value="regular">Regular</option>
                  <option value="vip">⭐ VIP</option>
                </select>
              </label>
              <label className="field">
                Discount (%)
                <input type="number" min="0" max="100" step="0.5" value={form.discount_percent} onChange={set('discount_percent')} />
              </label>
            </div>
            <p className="muted small">The discount is applied automatically when this customer is chosen at checkout.</p>

            <label className="field">
              Credit limit (Rs)
              <input type="number" min="0" step="100" value={form.credit_limit} onChange={set('credit_limit')} />
            </label>
            <p className="muted small">The most this customer may owe you at one time. 0 means no credit (they must pay now).</p>
          </>
        )}

        <label className="field">
          Notes
          <input value={form.notes} onChange={set('notes')} placeholder="Allergies to remember, preferences..." />
        </label>

        {error && <div className="error">⚠️ {error}</div>}

        <div className="modal-actions">
          <button className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary grow" onClick={submit} disabled={busy}>
            {busy ? 'Saving...' : isEdit ? 'Save changes' : 'Add customer'}
          </button>
        </div>
      </div>
    </div>
  );
}