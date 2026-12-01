import { useState, useEffect } from 'react';
import { getAttendanceStatus, clockIn, clockOut } from '../api';
import { formatHours } from '../utils/time';

// The clock in / clock out button in the top bar
export default function ClockButton({ refreshOn, compact = false }) {
  const [status, setStatus] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);

  const load = () =>
    getAttendanceStatus()
      .then(setStatus)
      .catch(() => {});

  // refresh when the person changes tab, and every half minute
  useEffect(() => {
    load();
  }, [refreshOn]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
      load();
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  if (!status) return null;

  const toggle = async () => {
    setBusy(true);
    try {
      if (status.clocked_in) await clockOut();
      else await clockIn();
      await load();
    } catch (err) {
      window.alert(err.message || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const hours = status.since ? (now - new Date(status.since).getTime()) / 3600000 : 0;

    const label = status.clocked_in ? `🟢 Clocked in · ${formatHours(hours)} · Clock out` : '🕒 Clock in';
  const tip = status.clocked_in ? `Clocked in for ${formatHours(hours)}. Click to clock out` : 'Clock in';

  return (
    <button onClick={toggle} disabled={busy} title={tip}>
      {compact ? (status.clocked_in ? '🟢' : '🕒') : label}
    </button>
  );
}