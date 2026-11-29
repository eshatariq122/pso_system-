import { useState, useEffect } from 'react';
import {
  getUsers, createUser, updateUser, resetUserPassword, getLoginHistory, getActivityLog,
} from '../api';
import useDebounce from '../hooks/useDebounce';
import { useAuth } from './AuthContext';

// "Chrome on Windows" from the long browser text
function deviceName(ua = '') {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

const END_REASONS = {
  logout: 'Logged out',
  password_changed: 'Signed out (password changed)',
  password_reset: 'Signed out (password reset)',
  deactivated: 'Signed out (account turned off)',
};

const when = (v) => (v ? new Date(v).toLocaleString() : '—');

// ---------- add / edit a staff account ----------
function UserForm({ user, onClose, onSaved }) {
  const { user: me } = useAuth();
  const isEdit = !!user;
  const isSelf = isEdit && user.id === me.id;
  const [form, setForm] = useState({
    username: user?.username || '',
    full_name: user?.full_name || '',
    role: user?.role || 'cashier',
    password: '',
    is_active: user ? user.is_active : true,
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  const submit = async () => {
    setError('');
    if (!form.full_name.trim()) return setError('Full name is required');
    setBusy(true);
    try {
      if (isEdit) {
        await updateUser(user.id, { full_name: form.full_name, role: form.role, is_active: form.is_active });
      } else {
        await createUser({ username: form.username, full_name: form.full_name, role: form.role, password: form.password });
      }
      onSaved();
    } catch (err) {
      setError(err.message || 'Could not save');
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal form-modal narrow">
        <h2>{isEdit ? '✏️ Edit staff account' : '➕ New staff account'}</h2>

        <label className="field">
          Full name *
          <input value={form.full_name} onChange={set('full_name')} autoFocus />
        </label>
        <label className="field">
          Username *
          <input value={form.username} onChange={set('username')} disabled={isEdit} autoCapitalize="none" />
          {!isEdit && <span className="hint">3-40 characters: letters, numbers, dot, dash or underscore</span>}
        </label>
        <label className="field">
          Role
          <select value={form.role} onChange={set('role')} disabled={isSelf}>
            <option value="cashier">Cashier (sells, looks up customers)</option>
            <option value="admin">Admin (full access)</option>
          </select>
        </label>
        {!isEdit && (
          <label className="field">
            Password * <span className="hint">(at least 8 characters)</span>
            <input type="password" value={form.password} onChange={set('password')} autoComplete="new-password" />
          </label>
        )}
        {isEdit && (
          <label className="check" style={{ marginTop: 12 }}>
            <input
              type="checkbox"
              checked={form.is_active}
              disabled={isSelf}
              onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
            />
            Account is active (untick to stop this person logging in)
          </label>
        )}
        {isSelf && <p className="muted small">You cannot change your own role or turn off your own account.</p>}

        {error && <div className="error">⚠️ {error}</div>}

        <div className="modal-actions">
          <button className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary grow" onClick={submit} disabled={busy}>
            {busy ? 'Saving...' : isEdit ? 'Save changes' : 'Create account'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- set someone's password ----------
function ResetPasswordDialog({ user, onClose, onDone }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await resetUserPassword(user.id, password);
      onDone();
    } catch (err) {
      setError(err.message || 'Could not reset the password');
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal form-modal narrow">
        <h2>🔑 Reset password</h2>
        <p className="muted">For <strong>{user.full_name}</strong> ({user.username}). They will be signed out everywhere.</p>
        <label className="field">
          New password <span className="hint">(at least 8 characters)</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus autoComplete="new-password" />
        </label>
        {error && <div className="error">⚠️ {error}</div>}
        <div className="modal-actions">
          <button className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn-primary grow" onClick={submit} disabled={busy || password.length < 8}>
            {busy ? 'Saving...' : 'Reset password'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------- tab 1: the accounts ----------
function UsersTab() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // null, 'new', or a user
  const [resetting, setResetting] = useState(null);
  const [notice, setNotice] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    getUsers()
      .then(setUsers)
      .catch((err) => setError(err.message || 'Could not load staff'));
  }, [reloadKey]);

  const reload = () => setReloadKey((k) => k + 1);

  return (
    <>
      <div className="topbar" style={{ marginBottom: 12 }}>
        <span className="muted">{users.length} accounts</span>
        <button className="btn-primary" onClick={() => setEditing('new')}>＋ Add staff account</button>
      </div>

      {error && <div className="error">⚠️ {error}</div>}
      {notice && <div className="notice">{notice}</div>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Username</th>
              <th>Role</th>
              <th>Last login</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <strong>{u.full_name}</strong>
                  {u.id === me.id && <span className="badge vip">You</span>}
                </td>
                <td>{u.username}</td>
                <td className="cap">{u.role}</td>
                <td>{when(u.last_login_at)}</td>
                <td>
                  <span className={`status ${u.is_active ? 'active' : 'off'}`}>{u.is_active ? 'Active' : 'Turned off'}</span>
                </td>
                <td className="actions-col">
                  <button className="icon-btn" onClick={() => setEditing(u)}>Edit</button>
                  <button className="icon-btn" onClick={() => setResetting(u)}>Reset password</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <UserForm
          user={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
      {resetting && (
        <ResetPasswordDialog
          user={resetting}
          onClose={() => setResetting(null)}
          onDone={() => {
            setNotice(`Password reset for ${resetting.full_name}.`);
            setResetting(null);
          }}
        />
      )}
    </>
  );
}

// small helper: a person filter
function PersonFilter({ users, value, onChange }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Everyone</option>
      {users.map((u) => (
        <option key={u.id} value={u.id}>{u.full_name}</option>
      ))}
    </select>
  );
}

// ---------- tab 2: login and logout history ----------
function LoginsTab() {
  const [users, setUsers] = useState([]);
  const [userId, setUserId] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState('');

  useEffect(() => {
    getUsers().then(setUsers).catch(() => {});
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getLoginHistory({ userId, page, limit: 15 }, controller.signal)
      .then((r) => {
        setRows(r.data);
        setTotalPages(r.totalPages);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message || 'Could not load history');
      });
    return () => controller.abort();
  }, [userId, page]);

  return (
    <>
      <div className="filters">
        <PersonFilter users={users} value={userId} onChange={(v) => { setUserId(v); setPage(1); }} />
      </div>
      {error && <div className="error">⚠️ {error}</div>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Person</th>
              <th>Logged in</th>
              <th>Logged out</th>
              <th>Device</th>
              <th>IP address</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id}>
                <td><strong>{s.full_name}</strong><div className="muted small">{s.username}</div></td>
                <td>{when(s.logged_in_at)}</td>
                <td>
                  {s.status === 'active' && <span className="status active">Active now</span>}
                  {s.status === 'expired' && <span className="status expired">Session expired</span>}
                  {s.status === 'ended' && (
                    <>
                      {when(s.logged_out_at)}
                      <div className="muted small">{END_REASONS[s.end_reason] || ''}</div>
                    </>
                  )}
                </td>
                <td>{deviceName(s.user_agent)}</td>
                <td className="muted">{s.ip || '—'}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="5" className="empty">No logins yet</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="pagination">
        <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>◀ Prev</button>
        <span>Page {page} of {totalPages}</span>
        <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>Next ▶</button>
      </div>
    </>
  );
}

// ---------- tab 3: who did what ----------
function ActivityTab() {
  const [users, setUsers] = useState([]);
  const [userId, setUserId] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    getUsers().then(setUsers).catch(() => {});
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getActivityLog({ userId, search: debouncedSearch.trim(), page, limit: 20 }, controller.signal)
      .then((r) => {
        setRows(r.data);
        setTotalPages(r.totalPages);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message || 'Could not load activity');
      });
    return () => controller.abort();
  }, [userId, debouncedSearch, page]);

  return (
    <>
      <div className="filters">
        <input
          type="text"
          placeholder="🔍 Search what was done (e.g. refund, stock, product)"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <PersonFilter users={users} value={userId} onChange={(v) => { setUserId(v); setPage(1); }} />
      </div>
      {error && <div className="error">⚠️ {error}</div>}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>What</th>
              <th>IP address</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td>{when(a.created_at)}</td>
                <td>{a.full_name || <span className="muted">Unknown</span>}</td>
                <td>{a.action}</td>
                <td className="muted">{a.ip || '—'}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan="4" className="empty">No activity found</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="pagination">
        <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>◀ Prev</button>
        <span>Page {page} of {totalPages}</span>
        <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>Next ▶</button>
      </div>
    </>
  );
}

export default function StaffPage() {
  const [tab, setTab] = useState('users');
  return (
    <div className="page">
      <header className="topbar">
        <h1>🛡️ Staff & Security</h1>
      </header>
      <div className="sub-tabs">
        <button className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}>Staff accounts</button>
        <button className={tab === 'logins' ? 'active' : ''} onClick={() => setTab('logins')}>Login history</button>
        <button className={tab === 'activity' ? 'active' : ''} onClick={() => setTab('activity')}>Activity log</button>
      </div>
      {tab === 'users' && <UsersTab />}
      {tab === 'logins' && <LoginsTab />}
      {tab === 'activity' && <ActivityTab />}
    </div>
  );
}