import { useState, useEffect } from 'react';
import { getCustomers } from '../api';
import useDebounce from '../hooks/useDebounce';
import CustomerForm from './CustomerForm';

// Sits at the top of the cart: choose who the sale is for (or leave as walk-in)
export default function CustomerPicker({ customer, onChange }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [creating, setCreating] = useState(false);

  const debouncedSearch = useDebounce(search, 250);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    getCustomers({ search: debouncedSearch.trim(), sort: 'recent', page: 1, limit: 6 }, controller.signal)
      .then((r) => setResults(r.data))
      .catch(() => {});
    return () => controller.abort();
  }, [open, debouncedSearch]);

  const close = () => {
    setOpen(false);
    setSearch('');
    setResults([]);
  };

  if (customer) {
    return (
      <div className="customer-chip">
        <div>
          <strong>👤 {customer.name}</strong>
          {customer.membership === 'vip' && <span className="badge vip">VIP</span>}
          <div className="muted small">
            {customer.phone || customer.customer_no}
            {Number(customer.discount_percent) > 0 && ` · ${Number(customer.discount_percent)}% discount`}
                        {Number(customer.balance_due) > 0 && ` · owes Rs ${Number(customer.balance_due)}`}
          </div>
        </div>
        <button className="link" onClick={() => onChange(null)}>Remove</button>
      </div>
    );
  }

  return (
    <div className="customer-picker">
      {!open ? (
        <button className="chip full" onClick={() => setOpen(true)}>
          👤 Walk-in customer · click to add a customer
        </button>
      ) : (
        <>
          <input
            autoFocus
            placeholder="Search customer name or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="po-search-results">
            {results.map((c) => (
              <button
                key={c.id}
                className="result"
                onClick={() => {
                  onChange(c);
                  close();
                }}
              >
                <div>
                  <strong>{c.name}</strong>
                  {c.membership === 'vip' && <span className="badge vip">VIP</span>}
                  <div className="muted small">{c.phone || c.customer_no}</div>
                </div>
                <div className="right small muted">
                  {Number(c.discount_percent) > 0 ? `${Number(c.discount_percent)}% off` : ''}
                </div>
              </button>
            ))}
            {results.length === 0 && <div className="empty small">No customers found</div>}
          </div>
          <div className="picker-actions">
            <button className="link" onClick={() => setCreating(true)}>＋ New customer</button>
            <button className="link" onClick={close}>Cancel</button>
          </div>
        </>
      )}

      {creating && (
        <CustomerForm
          customer={null}
          onClose={() => setCreating(false)}
          onSaved={(saved) => {
            setCreating(false);
            close();
            onChange(saved);
          }}
        />
      )}
    </div>
  );
}