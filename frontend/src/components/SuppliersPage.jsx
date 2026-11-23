import { useState, useEffect } from 'react';
import { getSuppliers, createSupplier, updateSupplier, deleteSupplier } from '../api';
import useDebounce from '../hooks/useDebounce';

const EMPTY = { name: '', contact_person: '', phone: '', email: '', address: '', notes: '' };

function SupplierForm({ supplier, onClose, onSaved }) {
  const isEdit = !!supplier;
  const [form, setForm] = useState(
    isEdit ? Object.fromEntries(Object.keys(EMPTY).map((k) => [k, supplier[k] || ''])) : EMPTY
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  const submit = async () => {
    if (!form.name.trim()) return setError('Supplier name is required');
    setBusy(true);
    setError('');
    try {
      const saved = isEdit ? await updateSupplier(supplier.id, form) : await createSupplier(form);
      onSaved(saved);
    } catch (err) {
      setError(err.message || 'Could not save supplier');
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal form-modal narrow">
        <h2>{isEdit ? '✏️ Edit supplier' : '➕ Add supplier'}</h2>

        <label className="field">
          Supplier name *
          <input value={form.name} onChange={set('name')} autoFocus />
        </label>
        <label className="field">
          Contact person
          <input value={form.contact_person} onChange={set('contact_person')} />
        </label>
        <label className="field">
          Phone
          <input value={form.phone} onChange={set('phone')} />
        </label>
        <label className="field">
          Email
          <input type="email" value={form.email} onChange={set('email')} />
        </label>
        <label className="field">
          Address
          <input value={form.address} onChange={set('address')} />
        </label>
        <label className="field">
          Notes
          <input value={form.notes} onChange={set('notes')} placeholder="Payment terms, delivery days..." />
        </label>

        {error && <div className="error">⚠️ {error}</div>}

        <div className="modal-actions">
          <button className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary grow" onClick={submit} disabled={busy}>
            {busy ? 'Saving...' : isEdit ? 'Save changes' : 'Add supplier'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function SuppliersPage() {
  const [search, setSearch] = useState('');
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // null, 'new', or a supplier
  const [reloadKey, setReloadKey] = useState(0);

  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getSuppliers({ search: debouncedSearch.trim() }, controller.signal)
      .then((list) => {
        setSuppliers(list);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setError(err.message || 'Could not load suppliers');
        setLoading(false);
      });
    return () => controller.abort();
  }, [debouncedSearch, reloadKey]);

  const handleDelete = async (s) => {
    if (!window.confirm(`Delete supplier "${s.name}"?\n\nOld purchase orders keep their supplier name.`)) return;
    try {
      await deleteSupplier(s.id);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err.message || 'Could not delete supplier');
    }
  };

  return (
    <div className="page">
      <header className="topbar">
        <h1>🚚 Suppliers</h1>
        <div className="topbar-right">
          <span className="muted">{suppliers.length} suppliers</span>
          <button className="btn-primary" onClick={() => setEditing('new')}>＋ Add supplier</button>
        </div>
      </header>

      <div className="filters">
        <input
          type="text"
          placeholder="🔍 Search by name, contact person or phone"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      <div className={`table-wrap ${loading ? 'loading' : ''}`}>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Contact</th>
              <th>Phone</th>
              <th>Email</th>
              <th className="right">Orders</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {suppliers.map((s) => (
              <tr key={s.id}>
                <td>
                  <strong>{s.name}</strong>
                  {s.address && <div className="muted small">{s.address}</div>}
                </td>
                <td>{s.contact_person || '—'}</td>
                <td>{s.phone || '—'}</td>
                <td>{s.email || '—'}</td>
                <td className="right">{s.order_count}</td>
                <td className="actions-col">
                  <button className="icon-btn" onClick={() => setEditing(s)}>Edit</button>
                  <button className="icon-btn danger-btn" onClick={() => handleDelete(s)}>Delete</button>
                </td>
              </tr>
            ))}
            {!loading && suppliers.length === 0 && !error && (
              <tr><td colSpan="6" className="empty">No suppliers yet. Add your first one.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <SupplierForm
          supplier={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}