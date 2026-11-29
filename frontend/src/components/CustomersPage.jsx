import { useState, useEffect } from 'react';
import { getCustomers, deleteCustomer } from '../api';
import useDebounce from '../hooks/useDebounce';
import { fmt, toCents } from '../utils/money';
import CustomerForm from './CustomerForm';
import CustomerProfile from './CustomerProfile';
import LoyaltySettings from './LoyaltySettings';
import { useAuth } from './AuthContext';

const PAGE_SIZE = 15;

const SORTS = [
  { id: 'name', label: 'Sort: Name A-Z' },
  { id: 'spent', label: 'Sort: Highest spending' },
  { id: 'recent', label: 'Sort: Most recent purchase' },
  { id: 'orders', label: 'Sort: Most orders' },
    { id: 'owing', label: 'Sort: Owes the most' },
];

export default function CustomersPage() {
    const { isAdmin } = useAuth();
  const [search, setSearch] = useState('');
  const [membership, setMembership] = useState('');
  const [sort, setSort] = useState('name');
  const [inactive, setInactive] = useState(false);
    const [owing, setOwing] = useState(false);
  const [page, setPage] = useState(1);

  const [customers, setCustomers] = useState([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [editing, setEditing] = useState(null); // null, 'new', or a customer
  const [profileId, setProfileId] = useState(null);
    const [rulesOpen, setRulesOpen] = useState(false);

  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    getCustomers(
      {
        search: debouncedSearch.trim(),
        membership,
        sort,
        inactiveDays: inactive ? 60 : 0,
        owing,
        page,
        limit: PAGE_SIZE,
      },
      controller.signal
    )
      .then((r) => {
        setCustomers(r.data);
        setTotal(r.total);
        setTotalPages(r.totalPages);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setError(err.message || 'Could not load customers');
        setLoading(false);
      });
    return () => controller.abort();
  }, [debouncedSearch, membership, sort, inactive, owing, page, reloadKey]);

  const handleDelete = async (c) => {
    if (!window.confirm(`Delete customer "${c.name}"?\n\nTheir past sales stay in your records.`)) return;
    try {
      await deleteCustomer(c.id);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err.message || 'Could not delete customer');
    }
  };

  const reset = (setter) => (e) => {
    setter(e.target.value);
    setPage(1);
  };

  return (
    <div className="page">
      <header className="topbar">
        <h1>👥 Customers</h1>
        <div className="topbar-right">
          <span className="muted">{total.toLocaleString()} customers</span>
                             {isAdmin && (
            <button className="chip" onClick={() => setRulesOpen(true)}>⭐ Loyalty rules</button>
          )}
          <button className="btn-primary" onClick={() => setEditing('new')}>＋ Add customer</button>
        </div>
      </header>

      <div className="filters">
        <input
          type="text"
          placeholder="🔍 Search name, phone or customer number"
          value={search}
          onChange={reset(setSearch)}
        />
        <select value={membership} onChange={reset(setMembership)}>
          <option value="">All members</option>
          <option value="vip">⭐ VIP only</option>
          <option value="regular">Regular only</option>
        </select>
        <select value={sort} onChange={reset(setSort)}>
          {SORTS.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
        <label className="check">
          <input
            type="checkbox"
            checked={inactive}
            onChange={(e) => {
              setInactive(e.target.checked);
              setPage(1);
            }}
          />
          Not seen in 60+ days
        </label>
                <label className="check">
          <input
            type="checkbox"
            checked={owing}
            onChange={(e) => {
              setOwing(e.target.checked);
              setPage(1);
            }}
          />
          Owes money
        </label>
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      <div className={`table-wrap ${loading ? 'loading' : ''}`}>
        <table>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Phone</th>
              <th className="right">Discount</th>
                            <th className="right">Points</th>
                                          <th className="right">Owes</th>
              <th className="right">Orders</th>
              <th className="right">Total spent</th>
              <th>Last purchase</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {customers.map((c) => (
              <tr key={c.id} className="clickable" onClick={() => setProfileId(c.id)}>
                <td>
                  <strong>{c.name}</strong>
                  {c.membership === 'vip' && <span className="badge vip">VIP</span>}
                  <div className="muted small">{c.customer_no}</div>
                </td>
                <td>{c.phone || '—'}</td>
                <td className="right">{Number(c.discount_percent) > 0 ? `${Number(c.discount_percent)}%` : '—'}</td>
                                <td className="right">{c.loyalty_points}</td>
                                                <td className={`right ${Number(c.balance_due) > 0 ? 'owes' : ''}`}>
                  {Number(c.balance_due) > 0 ? fmt(toCents(c.balance_due)) : '—'}
                </td>
                <td className="right">{c.orders}</td>
                <td className="right">{fmt(toCents(c.total_spent))}</td>
                <td>{c.last_purchase ? new Date(c.last_purchase).toLocaleDateString() : 'Never'}</td>
                <td className="actions-col" onClick={(e) => e.stopPropagation()}>
                                    {isAdmin && (
                    <>
                      <button className="icon-btn" onClick={() => setEditing(c)}>Edit</button>
                      <button className="icon-btn danger-btn" onClick={() => handleDelete(c)}>Delete</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
            {!loading && customers.length === 0 && !error && (
              <tr><td colSpan="9" className="empty">No customers found</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="pagination">
        <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>◀ Prev</button>
        <span>Page {page} of {totalPages}</span>
        <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>Next ▶</button>
      </div>

      {editing && (
        <CustomerForm
          customer={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setReloadKey((k) => k + 1);
          }}
        />
      )}

      {rulesOpen && <LoyaltySettings onClose={() => setRulesOpen(false)} />}

      {profileId && (
        <CustomerProfile
          id={profileId}
          onClose={() => setProfileId(null)}
          onEdit={(c) => {
            setProfileId(null);
            setEditing(c);
          }}
        />
      )}
    </div>
  );
}