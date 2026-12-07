dashboard.js


import { useState, useEffect } from 'react';
import { getInventoryValuation, getInventoryAlerts } from '../api';
import DownloadButtons from './DownloadButtons';
import { fmt, toCents } from '../utils/money';

const money = (v) => fmt(toCents(v));

export default function DashboardPage({ onNavigate }) {
  const [valuation, setValuation] = useState(null);
  const [alerts, setAlerts] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');

    Promise.all([
      getInventoryValuation(controller.signal, showAll ? 2000 : 10),
      getInventoryAlerts(controller.signal),
    ])
      .then(([v, a]) => {
        setValuation(v);
        setAlerts(a);
        setLoading(false);
      })
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setError(err.message || 'Could not load the dashboard');
        setLoading(false);
      });

    return () => controller.abort();
  }, [reloadKey, showAll]);

  const categoryRows = valuation
    ? [
        ...valuation.by_category,
        ...(valuation.other_categories
          ? [valuation.other_categories]
          : []),
      ]
    : [];

  const maxRetail = Math.max(
    1,
    ...categoryRows.map((c) => Number(c.retail_value))
  );

  return (
    <div className="page">
      <header className="topbar">
        <h1>📊 Inventory Dashboard</h1>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <DownloadButtons report="inventory-valuation" />
          <button
            className="chip"
            onClick={() => setReloadKey((k) => k + 1)}
            disabled={loading}
          >
            {loading ? 'Loading...' : '↻ Refresh'}
          </button>
        </div>
      </header>

      {error && <div className="error">⚠️ {error}</div>}

      {alerts && (
        <>
          <h3 className="section-title">Needs attention</h3>
          <div className="alert-grid">
            <button
              className="alert-card amber"
              onClick={() => onNavigate('products', { lowStock: true })}
            >
              <div className="big">{alerts.low_stock.count}</div>
              <div>Low stock</div>
            </button>

            <button
              className="alert-card red"
              onClick={() => onNavigate('products', { lowStock: true })}
            >
              <div className="big">{alerts.out_of_stock.count}</div>
              <div>Out of stock (priced)</div>
            </button>

            <button
              className="alert-card red"
              onClick={() => onNavigate('expiry')}
            >
              <div className="big">{alerts.expiry.expired_units}</div>
              <div>
                Expired units ({alerts.expiry.expired_batches} batches)
              </div>
            </button>

            <button
              className="alert-card amber"
              onClick={() => onNavigate('expiry')}
            >
              <div className="big">{alerts.expiry.soon_units}</div>
              <div>
                Expiring in 30 days ({alerts.expiry.soon_batches} batches)
              </div>
            </button>

            <button
              className="alert-card blue"
              onClick={() => onNavigate('purchases')}
            >
              <div className="big">{alerts.pending_orders}</div>
              <div>Purchase orders waiting</div>
            </button>
          </div>
        </>
      )}

      {valuation && (
        <>
          <h3 className="section-title">Inventory value</h3>

          <div className="cards three">
            <div className="card">
              <div className="muted small">Value at cost price</div>
              <div className="big">{money(valuation.cost_value)}</div>
              <div className="muted small">
                what your stock cost you
              </div>
            </div>

            <div className="card">
              <div className="muted small">Value at selling price</div>
              <div className="big">{money(valuation.retail_value)}</div>
              <div className="muted small">
                what it sells for
              </div>
            </div>

            <div className="card green">
              <div className="muted small">Potential profit</div>
              <div className="big">
                {money(valuation.potential_profit)}
              </div>
              <div className="muted small">
                {valuation.margin_percent === null
                  ? 'needs cost prices'
                  : `${valuation.margin_percent}% margin`}
              </div>
            </div>
          </div>

          <p className="muted small">
            {valuation.total_units.toLocaleString()} units across{' '}
            {valuation.products_in_stock.toLocaleString()} products in stock.
            {valuation.missing_cost > 0 && (
              <>
                {' '}
                <strong>
                  {valuation.missing_cost.toLocaleString()} products have no
                  cost price
                </strong>
                , so the cost value and profit only count products that have
                one. Cost prices fill in automatically as you receive
                purchase orders.
              </>
            )}
          </p>

          <h3 className="section-title">
            Stock value by category (selling price)
          </h3>

          <div className={`bars ${showAll ? 'scroll' : ''}`}>
            {categoryRows.map((c) => (
              <div className="bar-row" key={c.name}>
                <div className="bar-label" title={c.name}>
                  {c.name}
                </div>

                <div className="bar-track">
                  <div
                    className={`bar-fill ${
                      c === valuation.other_categories ? 'other' : ''
                    }`}
                    style={{
                      width: `${
                        (Number(c.retail_value) / maxRetail) * 100
                      }%`,
                    }}
                  />
                </div>

                <div className="bar-value">
                  {money(c.retail_value)}
                  <span className="muted small">
                    {' '}· {c.units.toLocaleString()} units
                  </span>
                </div>
              </div>
            ))}

            {categoryRows.length === 0 && (
              <div className="empty">No stock yet</div>
            )}
          </div>

          {valuation.category_count > 10 && (
            <button
              className="chip"
              style={{ marginTop: 10 }}
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll
                ? 'Show top 10 only'
                : `Show all ${valuation.category_count} categories`}
            </button>
          )}
        </>
      )}

      {alerts && (
        <div className="two-col">
          <div>
            <h3 className="section-title">Running low</h3>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th className="right">Stock</th>
                    <th className="right">Alert at</th>
                  </tr>
                </thead>

                <tbody>
                  {alerts.low_stock.items.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.brand_name}</strong>
                        <div className="muted small">{p.sku}</div>
                      </td>

                      <td className="right">
                        <span className="stock low">
                          {p.stock_quantity}
                        </span>
                      </td>

                      <td className="right">{p.min_stock_level}</td>
                    </tr>
                  ))}

                  {alerts.low_stock.items.length === 0 && (
                    <tr>
                      <td colSpan="3" className="empty">
                        ✅ Nothing running low
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h3 className="section-title">Expiring soon</h3>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Expiry</th>
                    <th className="right">Units</th>
                  </tr>
                </thead>

                <tbody>
                  {alerts.expiry.items.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <strong>{b.brand_name}</strong>
                        <div className="muted small">
                          {b.batch_no ? `Batch ${b.batch_no}` : b.sku}
                        </div>
                      </td>

                      <td>
                        <span
                          className={`exp ${
                            b.days_left < 0 ? 'expired' : 'soon'
                          }`}
                        >
                          {b.days_left < 0
                            ? `Expired ${-b.days_left}d ago`
                            : `${b.days_left}d left`}
                        </span>
                      </td>

                      <td className="right">
                        {b.quantity_remaining}
                      </td>
                    </tr>
                  ))}

                  {alerts.expiry.items.length === 0 && (
                    <tr>
                      <td colSpan="3" className="empty">
                        ✅ Nothing expiring in 30 days
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
