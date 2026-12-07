import { useState, useEffect } from 'react';
import { getPerformance } from '../api';
import DownloadButtons from './DownloadButtons';
import { fmt, toCents } from '../utils/money';
import { formatHours, rangePreset } from '../utils/time';

const money = (v) => fmt(toCents(v));

export default function PerformancePage() {
  const initial = rangePreset('month');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    getPerformance({ from, to }, controller.signal)
      .then(setReport)
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message || 'Could not load the report');
      });
    return () => controller.abort();
  }, [from, to]);

  const usePreset = (name) => {
    const r = rangePreset(name);
    setFrom(r.from);
    setTo(r.to);
  };

  const maxNet = report ? Math.max(1, ...report.data.map((r) => Number(r.net))) : 1;

  return (
    <div className="page">
      <header className="topbar">
        <h1>🏆 Employee Performance</h1>
        {report && <span className="muted">{report.totals.sales_count} sales · {money(report.totals.net)} net</span>}
      </header>

      <div className="filters">
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} title="From" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} title="To" />
        <button className="chip" onClick={() => usePreset('today')}>Today</button>
        <button className="chip" onClick={() => usePreset('7')}>Last 7 days</button>
        <button className="chip" onClick={() => usePreset('30')}>Last 30 days</button>
        <button className="chip" onClick={() => usePreset('month')}>This month</button>
        <DownloadButtons report="performance" params={{ from, to }} />
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      {report && (
        <>
          <h3 className="section-title">Net sales (after refunds)</h3>
          <div className="bars">
            {report.data.map((r) => (
              <div className="bar-row" key={r.id}>
                <div className="bar-label" title={r.full_name}>{r.full_name}</div>
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: `${(Number(r.net) / maxNet) * 100}%` }} />
                </div>
                <div className="bar-value">
                  {money(r.net)}
                  <span className="muted small"> · {r.sales_count} sales</span>
                </div>
              </div>
            ))}
            {report.data.length === 0 && <div className="empty">No staff</div>}
          </div>

          <h3 className="section-title">Details</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th className="right">Sales</th>
                  <th className="right">Net sales</th>
                  <th className="right">Average sale</th>
                  <th className="right">Items sold</th>
                  <th className="right">Discounts given</th>
                  <th className="right">Refunds</th>
                  <th className="right">Hours</th>
                  <th className="right">Net per hour</th>
                </tr>
              </thead>
              <tbody>
                {report.data.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.full_name}</strong><div className="muted small cap">{r.role}</div></td>
                    <td className="right">{r.sales_count}</td>
                    <td className="right"><strong>{money(r.net)}</strong></td>
                    <td className="right">{money(r.average_sale)}</td>
                    <td className="right">{r.items_sold}</td>
                    <td className="right">{money(r.discounts)}</td>
                    <td className="right">{Number(r.refunded) > 0 ? money(r.refunded) : '—'}</td>
                    <td className="right">{r.hours > 0 ? formatHours(r.hours) : '—'}</td>
                    <td className="right">{r.sales_per_hour ? money(r.sales_per_hour) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Sales made before logins were introduced have no employee and are not counted here. Net per hour
            appears once someone has worked at least 6 minutes in the period.
          </p>
        </>
      )}
    </div>
  );
}