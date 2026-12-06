import { useState, useEffect } from 'react';
import {
  ResponsiveContainer, ComposedChart, Bar, Line, BarChart, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from 'recharts';
import {
  getSalesReport, getCompare, getProductReport, getCategoryReport, getPaymentReport, getExpenseSummary,
} from '../api';
import { fmt, toCents } from '../utils/money';
import { rangePreset } from '../utils/time';

const money = (v) => fmt(toCents(v));

// 1250000 -> "1.3M", 45000 -> "45k"
const compact = (n) => {
  const a = Math.abs(n);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}k` : String(Math.round(a));
  return n < 0 ? `-${s}` : s;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function bucketLabel(bucket, group) {
  const d = new Date(`${bucket}T00:00:00`);
  if (group === 'year') return String(d.getFullYear());
  if (group === 'month') return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  if (group === 'week') return `Wk ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

const COLORS = ['#2563eb', '#16a34a', '#f59e0b', '#7c3aed', '#dc2626', '#0891b2'];

const PRESETS = [
  ['today', 'Today'],
  ['7', 'Last 7 days'],
  ['30', 'Last 30 days'],
  ['month', 'This month'],
  ['last_month', 'Last month'],
  ['year', 'This year'],
];

// ▲ 12.3%  (green when it is good news, red when it is bad news)
function Delta({ value, goodWhenUp = true }) {
  if (value === null || value === undefined) return <span className="muted small">no earlier data</span>;
  if (value === 0) return <span className="muted small">no change</span>;
  const up = value > 0;
  return (
    <span className={`delta ${up === goodWhenUp ? 'good' : 'bad'}`}>
      {up ? '▲' : '▼'} {Math.abs(value)}%
    </span>
  );
}

export default function ReportsPage() {
  const initial = rangePreset('30');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [preset, setPreset] = useState('30');
  const [group, setGroup] = useState(''); // '' = choose automatically
  const [mode, setMode] = useState('previous');
  const [tab, setTab] = useState('overview');
  const [productSort, setProductSort] = useState('revenue');

  const [report, setReport] = useState(null);
  const [compare, setCompare] = useState(null);
  const [payments, setPayments] = useState(null);
  const [categories, setCategories] = useState(null);
  const [products, setProducts] = useState(null);
  const [expenses, setExpenses] = useState(null);
  const [error, setError] = useState('');

  const fail = (err) => {
    if (err.name !== 'AbortError') setError(err.message || 'Could not load the report');
  };

  useEffect(() => {
    const c = new AbortController();
    setError('');
    getSalesReport({ from, to, group }, c.signal).then(setReport).catch(fail);
    return () => c.abort();
  }, [from, to, group]);

  useEffect(() => {
    const c = new AbortController();
    getCompare({ from, to, mode }, c.signal).then(setCompare).catch(fail);
    return () => c.abort();
  }, [from, to, mode]);

  useEffect(() => {
    if (tab !== 'overview') return;
    const c = new AbortController();
    getPaymentReport({ from, to }, c.signal).then(setPayments).catch(fail);
    getCategoryReport({ from, to, limit: 10 }, c.signal).then(setCategories).catch(fail);
    return () => c.abort();
  }, [tab, from, to]);

  useEffect(() => {
    if (tab !== 'products') return;
    const c = new AbortController();
    getProductReport({ from, to, sort: productSort, limit: 10 }, c.signal).then(setProducts).catch(fail);
    return () => c.abort();
  }, [tab, from, to, productSort]);

  useEffect(() => {
    if (tab !== 'profit') return;
    getExpenseSummary({ from, to }).then(setExpenses).catch(fail);
  }, [tab, from, to]);

  const choosePreset = (name) => {
    const r = rangePreset(name);
    setFrom(r.from);
    setTo(r.to);
    setPreset(name);
  };

  const t = report?.totals;
  const change = compare?.change;

  const trend = report
    ? report.series.map((s) => ({
        label: bucketLabel(s.bucket, report.group),
        'Net revenue': Number(s.net_revenue),
        'Gross profit': Number(s.gross_profit),
      }))
    : [];

  return (
    <div className="page">
      <header className="topbar">
        <h1>📈 Sales Reports</h1>
        {report && (
          <span className="muted">
            {report.from} to {report.to} · {report.days} days
          </span>
        )}
      </header>

      {/* ---------- period ---------- */}
      <div className="filters">
        {PRESETS.map(([id, label]) => (
          <button key={id} className={`chip ${preset === id ? 'chip-on' : ''}`} onClick={() => choosePreset(id)}>
            {label}
          </button>
        ))}
        <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPreset(''); }} title="From" />
        <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPreset(''); }} title="To" />
        <select value={group} onChange={(e) => setGroup(e.target.value)} title="Group the graph by">
          <option value="">Group: automatic</option>
          <option value="day">Group: by day</option>
          <option value="week">Group: by week</option>
          <option value="month">Group: by month</option>
          <option value="year">Group: by year</option>
        </select>
      </div>

      {error && <div className="error">⚠️ {error}</div>}

      {/* ---------- the numbers that matter ---------- */}
      {t && (
        <>
          <div className="kpis">
            <div className="kpi">
              <div className="muted small">Net revenue</div>
              <div className="big">{money(t.net_revenue)}</div>
              <Delta value={change?.net_revenue} />
            </div>
            <div className="kpi">
              <div className="muted small">Orders</div>
              <div className="big">{t.orders.toLocaleString()}</div>
              <Delta value={change?.orders} />
            </div>
            <div className="kpi">
              <div className="muted small">Average order</div>
              <div className="big">{money(t.average_order)}</div>
              <Delta value={change?.average_order} />
            </div>
            <div className="kpi">
              <div className="muted small">Gross profit{t.margin_percent !== null ? ` · ${t.margin_percent}% margin` : ''}</div>
              <div className="big">{money(t.gross_profit)}</div>
              <Delta value={change?.gross_profit} />
            </div>
            <div className="kpi">
              <div className="muted small">Expenses</div>
              <div className="big">{money(t.expenses)}</div>
              <Delta value={change?.expenses} goodWhenUp={false} />
            </div>
            <div className={`kpi ${Number(t.net_profit) < 0 ? 'loss' : 'gain'}`}>
              <div className="muted small">Net profit (after expenses)</div>
              <div className="big">{money(t.net_profit)}</div>
              <Delta value={change?.net_profit} />
            </div>
          </div>

          <div className="compare-row small muted">
            Compared with
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="previous">the period just before</option>
              <option value="year">the same dates last year</option>
            </select>
            {compare && <span>({compare.previous.from} to {compare.previous.to})</span>}
          </div>

          {Number(t.missing_cost_revenue) > 0 && (
            <div className="notice">
              ⚠️ {money(t.missing_cost_revenue)} of your sales were for products with <strong>no cost price</strong>, so
              profit only counts the rest. Cost prices fill in when you receive purchase orders, or you can enter them in Products.
            </div>
          )}
        </>
      )}

      <div className="sub-tabs" style={{ marginTop: 16 }}>
        <button className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>Overview</button>
        <button className={tab === 'products' ? 'active' : ''} onClick={() => setTab('products')}>Best & slow sellers</button>
        <button className={tab === 'profit' ? 'active' : ''} onClick={() => setTab('profit')}>Profit & loss</button>
      </div>

      {/* ================= OVERVIEW ================= */}
      {tab === 'overview' && (
        <>
          <h3 className="section-title">Revenue and profit over time</h3>
          <div className="chart-box">
            {trend.length === 0 || trend.every((p) => p['Net revenue'] === 0 && p['Gross profit'] === 0) ? (
              <div className="empty">No sales in this period</div>
            ) : (
              <ResponsiveContainer width="100%" height={320}>
                <ComposedChart data={trend} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 12 }} tickFormatter={compact} width={48} />
                  <Tooltip formatter={(v) => money(v)} />
                  <Legend />
                  <Bar dataKey="Net revenue" fill="#93c5fd" radius={[3, 3, 0, 0]} />
                  <Line type="monotone" dataKey="Gross profit" stroke="#16a34a" strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="two-col">
            <div>
              <h3 className="section-title">How customers paid</h3>
              <div className="chart-box">
                {payments && Number(payments.total) > 0 ? (
                  <>
                    <ResponsiveContainer width="100%" height={220}>
                      <PieChart>
                        <Pie
                          data={payments.data.filter((d) => Number(d.amount) > 0).map((d) => ({ name: d.label, value: Number(d.amount) }))}
                          dataKey="value"
                          nameKey="name"
                          outerRadius={90}
                          innerRadius={48}
                        >
                          {payments.data.filter((d) => Number(d.amount) > 0).map((d, i) => (
                            <Cell key={d.method} fill={COLORS[i % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(v) => money(v)} />
                      </PieChart>
                    </ResponsiveContainer>
                    <table className="mini-table">
                      <tbody>
                        {payments.data.map((d) => (
                          <tr key={d.method}>
                            <td>{d.label}</td>
                            <td className="right">{money(d.amount)}</td>
                            <td className="right muted">{d.percent}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {payments.debt_collected.length > 0 && (
                      <p className="muted small">
                        Also collected from customers who owed money:{' '}
                        {payments.debt_collected.map((c) => `${money(c.amount)} (${c.method.replace('_', ' ')})`).join(', ')}
                      </p>
                    )}
                  </>
                ) : (
                  <div className="empty">No payments in this period</div>
                )}
              </div>
            </div>

            <div>
              <h3 className="section-title">Sales by category</h3>
              <div className="chart-box">
                {categories && categories.data.length > 0 ? (
                  <ResponsiveContainer width="100%" height={Math.max(220, (categories.data.length + (categories.other ? 1 : 0)) * 34)}>
                    <BarChart
                      layout="vertical"
                      data={[...categories.data, ...(categories.other ? [categories.other] : [])].map((c) => ({
                        name: c.name,
                        Revenue: Number(c.revenue),
                      }))}
                      margin={{ top: 0, right: 20, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 12 }} tickFormatter={compact} />
                      <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 12 }} />
                      <Tooltip formatter={(v) => money(v)} />
                      <Bar dataKey="Revenue" fill="#2563eb" radius={[0, 3, 3, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="empty">No sales in this period</div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ================= BEST & SLOW SELLERS ================= */}
      {tab === 'products' && (
        <>
          <div className="filters" style={{ marginTop: 12 }}>
            <select value={productSort} onChange={(e) => setProductSort(e.target.value)}>
              <option value="revenue">Best sellers by money earned</option>
              <option value="quantity">Best sellers by units sold</option>
            </select>
          </div>

          <h3 className="section-title">🏅 Best sellers</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Product</th>
                  <th className="right">Units sold</th>
                  <th className="right">Revenue</th>
                  <th className="right">Profit</th>
                </tr>
              </thead>
              <tbody>
                {products?.best.map((p, i) => (
                  <tr key={p.id}>
                    <td className="muted">{i + 1}</td>
                    <td><strong>{p.name}</strong><div className="muted small">{p.sku}</div></td>
                    <td className="right">{p.qty.toLocaleString()}</td>
                    <td className="right">{money(p.revenue)}</td>
                    <td className="right">{Number(p.profit) !== 0 ? money(p.profit) : <span className="muted">—</span>}</td>
                  </tr>
                ))}
                {products && products.best.length === 0 && (
                  <tr><td colSpan="5" className="empty">No sales in this period</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <h3 className="section-title">🐌 Slow movers (in stock but not selling)</h3>
          <p className="muted small">
            Products you have on the shelf that sold the fewest units in this period. The ones with the most money tied
            up come first, which makes them good candidates for a discount, a smaller next order, or a return to the supplier.
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="right">Sold in period</th>
                  <th className="right">In stock</th>
                  <th className="right">Money tied up</th>
                </tr>
              </thead>
              <tbody>
                {products?.slow.map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.name}</strong><div className="muted small">{p.sku}</div></td>
                    <td className="right">{p.qty_sold === 0 ? <span className="status off">none</span> : p.qty_sold}</td>
                    <td className="right">{p.stock_quantity}</td>
                    <td className="right">{money(p.stock_value)}</td>
                  </tr>
                ))}
                {products && products.slow.length === 0 && (
                  <tr><td colSpan="4" className="empty">Nothing in stock</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ================= PROFIT & LOSS ================= */}
      {tab === 'profit' && t && (
        <>
          <h3 className="section-title">Profit & loss statement</h3>
          <div className="pnl">
            <div className="pnl-row"><span>Sales</span><span>{money(t.sales)}</span></div>
            <div className="pnl-row"><span>− Refunds</span><span>{money(t.refunds)}</span></div>
            <div className="pnl-row pnl-sub-total"><span>Net revenue</span><span>{money(t.net_revenue)}</span></div>
            <div className="pnl-row pnl-indent muted">
              <span>from products with a cost price</span>
              <span>{money((toCents(t.net_revenue) - toCents(t.missing_cost_revenue)) / 100)}</span>
            </div>
            <div className="pnl-row pnl-indent muted">
              <span>from products with no cost price (not counted in profit)</span>
              <span>{money(t.missing_cost_revenue)}</span>
            </div>
            <div className="pnl-row"><span>− Cost of goods sold</span><span>{money(t.cogs)}</span></div>
            <div className="pnl-row pnl-total">
              <span>Gross profit{t.margin_percent !== null ? ` (${t.margin_percent}% margin)` : ''}</span>
              <span>{money(t.gross_profit)}</span>
            </div>

            <div className="pnl-row"><span>− Expenses</span><span>{money(t.expenses)}</span></div>
            {expenses?.by_category.map((c) => (
              <div className="pnl-row pnl-indent muted" key={c.category}>
                <span>{c.category}</span>
                <span>{money(c.total)}</span>
              </div>
            ))}

            <div className={`pnl-row pnl-total ${Number(t.net_profit) < 0 ? 'loss' : 'gain'}`}>
              <span>Net profit</span>
              <span>{money(t.net_profit)}</span>
            </div>
          </div>
          <p className="muted small">
            Profit is worked out from the cost price saved on each sale. Add your rent, salaries and bills on the
            <strong> Expenses</strong> page so net profit shows what you really keep.
          </p>
        </>
      )}
    </div>
  );
}