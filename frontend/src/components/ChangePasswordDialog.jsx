import { useState } from 'react';
import { changePassword } from '../api';

export default function ChangePasswordDialog({ onClose }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError('');
    if (next.length < 8) return setError('The new password must be at least 8 characters');
    if (next !== confirm) return setError('The two new passwords do not match');
    setBusy(true);
    try {
      await changePassword({ current_password: current, new_password: next });
      setDone(true);
    } catch (err) {
      setError(err.message || 'Could not change the password');
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal form-modal narrow">
        <h2>🔑 Change password</h2>
        {done ? (
          <>
            <p>✅ Your password was changed. Any other devices you were logged in on have been signed out.</p>
            <div className="modal-actions">
              <button className="btn-primary grow" onClick={onClose}>Done</button>
            </div>
          </>
        ) : (
          <>
            <label className="field">
              Current password
              <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />
            </label>
            <label className="field">
              New password
              <input type="password" value={next} onChange={(e) => setNext(e.target.value)} />
            </label>
            <label className="field">
              Repeat new password
              <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </label>
            {error && <div className="error">⚠️ {error}</div>}
            <div className="modal-actions">
              <button className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
              <button className="btn-primary grow" onClick={submit} disabled={busy || !current || !next}>
                {busy ? 'Saving...' : 'Change password'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}