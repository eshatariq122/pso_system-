import { useState, useEffect } from 'react';
import { getLoyaltySettings, updateLoyaltySettings } from '../api';

export default function LoyaltySettings({ onClose }) {
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getLoyaltySettings()
      .then((s) =>
        setForm({
          enabled: s.enabled,
          spend_per_point: String(Number(s.spend_per_point)),
          rs_per_point: String(Number(s.rs_per_point)),
          min_redeem_points: String(s.min_redeem_points),
          vip_multiplier: String(Number(s.vip_multiplier)),
        })
      )
      .catch((err) => setError(err.message || 'Could not load the rules'));
  }, []);

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await updateLoyaltySettings(form);
      onClose();
    } catch (err) {
      setError(err.message || 'Could not save the rules');
      setBusy(false);
    }
  };

  return (
    <div className="overlay">
      <div className="modal form-modal narrow">
        <h2>⭐ Loyalty rules</h2>

        {!form ? (
          error ? <div className="error">⚠️ {error}</div> : <p className="muted">Loading...</p>
        ) : (
          <>
            <label className="check" style={{ marginTop: 12 }}>
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              />
              Loyalty points are turned on
            </label>

            <label className="field">
              Customer earns 1 point for every (Rs) spent
              <input type="number" min="1" step="1" value={form.spend_per_point} onChange={set('spend_per_point')} />
            </label>
            <label className="field">
              Each point is worth (Rs) when used
              <input type="number" min="0.01" step="0.01" value={form.rs_per_point} onChange={set('rs_per_point')} />
            </label>
            <label className="field">
              Minimum points needed to use points
              <input type="number" min="0" step="1" value={form.min_redeem_points} onChange={set('min_redeem_points')} />
            </label>
            <label className="field">
              VIP customers earn this many times more points
              <input type="number" min="1" max="10" step="0.5" value={form.vip_multiplier} onChange={set('vip_multiplier')} />
            </label>

            <p className="muted small">
              Example: with the values above, a Rs {Number(form.spend_per_point) * 10 || 0} bill earns 10 points
              ({Number(form.vip_multiplier) > 1 ? `${10 * Number(form.vip_multiplier)} for VIPs, ` : ''}
              worth Rs {(10 * Number(form.rs_per_point) || 0).toFixed(2)} when used).
            </p>

            {error && <div className="error">⚠️ {error}</div>}

            <div className="modal-actions">
              <button className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
              <button className="btn-primary grow" onClick={save} disabled={busy}>
                {busy ? 'Saving...' : 'Save rules'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}