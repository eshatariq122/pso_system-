import { useState, useEffect } from 'react';
import { getAuthStatus, setupAdmin } from '../api';
import { useAuth } from './AuthContext';

export default function LoginPage() {
  const { signIn, startWith } = useAuth();
  const [setupMode, setSetupMode] = useState(null); // null = still checking
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getAuthStatus()
      .then((r) => setSetupMode(r.setup_required))
      .catch(() => {
        setSetupMode(false);
        setError('Cannot reach the server. Is the backend running?');
      });
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (setupMode && password !== confirm) return setError('The two passwords do not match');
    setBusy(true);
    try {
      if (setupMode) {
        startWith(await setupAdmin({ username, full_name: fullName, password }));
      } else {
        await signIn(username, password);
      }
    } catch (err) {
      setError(err.message || 'Could not log in');
      setBusy(false);
    }
  };

  if (setupMode === null) {
    return (
      <div className="login-wrap">
        <p className="muted">Checking...</p>
      </div>
    );
  }

  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <h1>💊 Pharmacy POS</h1>
        <p className="muted">
          {setupMode ? 'Welcome! Create the owner (admin) account to get started.' : 'Please log in to continue.'}
        </p>

        {setupMode && (
          <label className="field">
            Your full name
            <input value={fullName} onChange={(e) => setFullName(e.target.value)} autoFocus />
          </label>
        )}
        <label className="field">
          Username
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoFocus={!setupMode}
            autoCapitalize="none"
            autoComplete="username"
          />
        </label>
        <label className="field">
          Password {setupMode && <span className="hint">(at least 8 characters)</span>}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={setupMode ? 'new-password' : 'current-password'}
          />
        </label>
        {setupMode && (
          <label className="field">
            Repeat password
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
          </label>
        )}

        {error && <div className="error">⚠️ {error}</div>}

        <button className="pay" type="submit" disabled={busy || !username || !password}>
          {busy ? 'Please wait...' : setupMode ? 'Create admin account' : 'Log in'}
        </button>
      </form>
    </div>
  );
}