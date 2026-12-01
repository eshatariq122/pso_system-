import { useState, useEffect } from 'react';
import { getAttendance, getAttendanceSummary, closeAttendanceRecord, getUsers } from '../api';
import { useAuth } from './AuthContext';
import { formatHours, rangePreset } from '../utils/time';

const when = (v) => (v ? new Date(v).toLocaleString() : '—');

export default function AttendancePage() {
  const { isAdmin } = useAuth();
  const initial = rangePreset('month');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [userId, setUserId] = useState('');
  const [users, setUsers] = useState([]);
  const [summary, setSummary] = useState([]);
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (isAdmin) getUsers().then(setUsers).catch(() => {});
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    getAttendanceSummary({ from, to })
      .then(setSummary)
      .catch((err) => setError(err.message || 'Could not load the summary'));
  }, [isAdmin, from, to, reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    getAttendance({ userId, from, to, page, limit: 15 }, controller.signal)
      .then((r) => {
        setRows(r.data);
        setTotalPages(r.totalPages);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message || 'Could not load attendance');
      });
    return () => controller.abort();
  }, [userId, from, to, page, reloadKey]);

  const usePreset = (name) => {
    const r = rangePreset(name);
    setFrom(r.from);
    setTo(r.to);
    setPage(1);
  };

  const fixRecord = async (record) => {
    const typed = window.prompt(
      `${record.full_name} is still clocked in since ${when(record.clock_in)}.\n\nWhen did they actually leave? Type a time like 2026-11-27 18:30, or leave empty to clock them out right now.`,
      ''
    );
    if (typed === null) return;
    let clock_out;
    if (typed.trim()) {
      const d = new Date(typed.trim().replace(' ', 'T'));
      if (Number.isNaN(d.getTime())) return window.alert('That time is not valid. Use the format 2026-11-27 18:30');
      clock_out = d.toISOString();
    }
    try {
      await closeAttendanceRecord(record.id, clock_out);
      setReloadKey((k) => k + 1);
    } catch (err) {
      window.alert(err.message || 'Could not close the record');
    }
  };

  const hoursAgo = (v) => (Date.now() - new Date(v).getTime()) / 3600000;

  return (
    <div className="page">
      <header className="topbar">
        <h1>🕒 Attendance</h1>
      </header>

      <div className="filters">
        <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} title="From" />
        <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} title="To" />
        <button className="chip" onClick={() => usePreset('today')}>Today</button>
        <button className="chip" onClick={() => usePreset('7')}>Last 7 days</button>
        <button className="chip" onClick={() => usePreset('month')}>This month</button>
        {isAdmin && (
          <select value={userId} onChange={(e) => { setUserId(e.target.value); setPage(1); }}>
            <option value="">Everyone</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.full_name}</option>
            ))}
          </select>
        )}
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      {isAdmin && (
        <>
          <h3 className="section-title">Hours worked</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Person</th>
                  <th className="right">Days worked</th>
                  <th className="right">Clock-ins</th>
                  <th className="right">Total hours</th>
                  <th className="right">Average per day</th>
                </tr>
              </thead>
              <tbody>
                {summary.map((s) => (
                  <tr key={s.id}>
                    <td><strong>{s.full_name}</strong><div className="muted small cap">{s.role}</div></td>
                    <td className="right">{s.days_worked}</td>
                    <td className="right">{s.records}</td>
                    <td className="right"><strong>{formatHours(s.total_hours)}</strong></td>
                    <td className="right">{s.days_worked > 0 ? formatHours(s.total_hours / s.days_worked) : '—'}</td>
                  </tr>
                ))}
                {summary.length === 0 && <tr><td colSpan="5" className="empty">No staff</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h3 className="section-title">{isAdmin ? 'Every clock-in and clock-out' : 'My clock-ins'}</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {isAdmin && <th>Person</th>}
              <th>Clocked in</th>
              <th>Clocked out</th>
              <th className="right">Hours</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                {isAdmin && <td><strong>{r.full_name}</strong></td>}
                <td>{when(r.clock_in)}</td>
                <td>
                  {r.clock_out ? (
                    <>
                      {when(r.clock_out)}
                      {r.note && <div className="muted small">{r.note}</div>}
                    </>
                  ) : (
                    <span className={`status ${hoursAgo(r.clock_in) > 16 ? 'expired' : 'active'}`}>
                      {hoursAgo(r.clock_in) > 16 ? 'Forgot to clock out?' : 'Still clocked in'}
                    </span>
                  )}
                </td>
                <td className="right">{formatHours(r.hours)}</td>
                <td className="actions-col">
                  {isAdmin && !r.clock_out && (
                    <button className="icon-btn" onClick={() => fixRecord(r)}>Close record</button>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={isAdmin ? 5 : 4} className="empty">No records in this period</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="pagination">
        <button onClick={() => setPage((p) => p - 1)} disabled={page <= 1}>◀ Prev</button>
        <span>Page {page} of {totalPages}</span>
        <button onClick={() => setPage((p) => p + 1)} disabled={page >= totalPages}>Next ▶</button>
      </div>
    </div>
  );
}