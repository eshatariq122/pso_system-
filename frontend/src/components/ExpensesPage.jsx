import { useState, useEffect } from 'react';
import { getExpenses, getExpenseSummary, createExpense, updateExpense, deleteExpense } from '../api';
import { fmt, toCents } from '../utils/money';
import { rangePreset, dayString } from '../utils/time';

const money = (v) => fmt(toCents(v));
const day = (v) => String(v).slice(0, 10);

const CATEGORIES = [
  'Rent', 'Salaries', 'Electricity', 'Water', 'Internet & phone', 'Transport',
  'Maintenance', 'Supplies', 'Marketing', 'Taxes & fees', 'Other',
];

const PRESETS = [
  ['7', 'Last 7 days'],
  ['30', 'Last 30 days'],
  ['month', 'This month'],
  ['last_month', 'Last month'],
  ['year', 'This year'],
];

function ExpenseForm({ expense, onClose, onSaved }) {
  const isEdit = !!expense;
  const [form, setForm] = useState({
    expense_date: expense ? day(expense.expense_date) : dayString(new Date()),
    category: expense ? expense.category : 'Rent',
    amount: expense ? String(Number(expense.amount)) : '',
    description: expense?.description || '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });
  const categories = CATEGORIES.includes(form.category) ? CATEGORIES : [form.category, ...CATEGORIES];

  const submit = async () => {
    setError('');
    if (!(Number(form.amount) > 0)) return setError('Enter the amount (above 0)');
    setBusy(true);
    try {
      if (isEdit) await updateExpense(expense.id, form);
      else await createExpense(form);
      onSaved();
    } catch (err) {
      setError(err.message || 'Could not save the expense');
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal form-modal narrow">
        <h2>{isEdit ? '✏️ Edit expense' : '➕ New expense'}</h2>

        <label className="field">
          Date
          <input type="date" value={form.expense_date} onChange={set('expense_date')} />
        </label>
        <label className="field">
          Category
          <select value={form.category} onChange={set('category')}>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Amount (Rs)
          <input type="number" min="0" step="0.01" value={form.amount} onChange={set('amount')} autoFocus />
        </label>
        <label className="field">
          Note (optional)
          <input value={form.description} onChange={set('description')} placeholder="e.g. November shop rent" />
        </label>

        {error && <div className="error">⚠️ {error}</div>}

        <div className="modal-actions">
          <button className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary grow" onClick={submit} disabled={busy}>
            {busy ? 'Saving...' : isEdit ? 'Save changes' : 'Add expense'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function ExpensesPage() {
  const initial = rangePreset('month');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [preset, setPreset] = useState('month');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState([]);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // null, 'new', or an expense
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    getExpenseSummary({ from, to })
      .then(setSummary)
      .catch((err) => setError(err.message || 'Could not load the summary'));
  }, [from, to, reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    getExpenses({ from, to, category, page, limit: 15 }, controller.signal)
      .then((r) => {
        setRows(r.data);
        setTotalPages(r.totalPages);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message || 'Could not load expenses');
      });
    return () => controller.abort();
  }, [from, to, category, page, reloadKey]);

  const choosePreset = (name) => {
    const r = rangePreset(name);
    setFrom(r.from);
    setTo(r.to);
    setPreset(name);
    setPage(1);
  };

  const remove = async (e) => {
    if (!window.confirm(`Delete this ${e.category} expense of ${money(e.amount)}?`)) return;
    try {
      await deleteExpense(e.id);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err.message || 'Could not delete the expense');
    }
  };

  const maxCat = summary ? Math.max(1, ...summary.by_category.map((c) => Number(c.total))) : 1;

  return (
    <div className="page">
      <header className="topbar">
        <h1>💸 Expenses</h1>
        <div className="topbar-right">
          {summary && <span className="muted">Total {money(summary.total)}</span>}
          <button className="btn-primary" onClick={() => setEditing('new')}>＋ Add expense</button>
        </div>
      </header>

      <div className="filters">
        {PRESETS.map(([id, label]) => (
          <button key={id} className={`chip ${preset === id ? 'chip-on' : ''}`} onClick={() => choosePreset(id)}>
            {label}
          </button>
        ))}
        <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPreset(''); setPage(1); }} title="From" />
        <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPreset(''); setPage(1); }} title="To" />
        <select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
          <option value="">All categories</option>
          {CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      {summary && summary.by_category.length > 0 && (
        <>
          <h3 className="section-title">Where the money went</h3>
          <div className="bars">
            {summary.by_category.map((c) => (
              <div className="bar-row" key={c.category}>
                <div className="bar-label">{c.category}</div>
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: `${(Number(c.total) / maxCat) * 100}%` }} />
                </div>
                <div className="bar-value">
                  {money(c.total)}
                  <span className="muted small"> · {c.count} {c.count === 1 ? 'entry' : 'entries'}</span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <h3 className="section-title">All expenses</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Category</th>
              <th>Note</th>
              <th>Added by</th>
              <th className="right">Amount</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td>{new Date(`${day(e.expense_date)}T00:00:00`).toLocaleDateString()}</td>
                <td><strong>{e.category}</strong></td>
                <td>{e.description || <span className="muted">—</span>}</td>
                <td className="muted">{e.added_by || '—'}</td>
                <td className="right">{money(e.amount)}</td>
                <td className="actions-col">
                  <button className="icon-btn" onClick={() => setEditing(e)}>Edit</button>
                  <button className="icon-btn danger-btn" onClick={() => remove(e)}>Delete</button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="6" className="empty">No expenses in this period</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="pagination">
        <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>◀ Prev</button>
        <span>Page {page} of {totalPages}</span>
        <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>Next ▶</button>
      </div>

      {editing && (
        <ExpenseForm
          expense={editing === 'new' ? null : editing}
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