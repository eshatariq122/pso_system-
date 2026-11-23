import { useState, useEffect } from 'react';
import { getPurchaseOrder, receivePurchaseOrder, cancelPurchaseOrder } from '../api';
import { fmt, toCents } from '../utils/money';

export default function PurchaseDetail({ id, onClose, onChanged }) {
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [receiving, setReceiving] = useState(false);
  const [rows, setRows] = useState({}); // item id -> { qty, cost, batch, expiry }
  const [invoice, setInvoice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getPurchaseOrder(id)
      .then(setOrder)
      .catch((err) => setError(err.message || 'Could not load order'));
  }, [id]);

  if (!order) {
    return (
      <div className="overlay" onClick={onClose}>
        <div className="modal po-modal" onClick={(e) => e.stopPropagation()}>
          {error ? <div className="error">⚠️ {error}</div> : <p className="muted">Loading...</p>}
          <button className="secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    );
  }

  const isOrdered = order.status === 'ordered';
  const isReceived = order.status === 'received';

  const startReceiving = () => {
    const init = {};
    order.items.forEach((i) => {
      init[i.id] = { qty: String(i.quantity_ordered), cost: String(i.unit_cost), batch: '', expiry: '' };
    });
    setRows(init);
    setInvoice(order.invoice_no || '');
    setReceiving(true);
    setError('');
  };

  const setRow = (itemId, field, value) =>
    setRows({ ...rows, [itemId]: { ...rows[itemId], [field]: value } });

  const receiveTotal = order.items.reduce((n, i) => {
    const r = rows[i.id];
    return r ? n + toCents(r.cost || 0) * (parseInt(r.qty, 10) || 0) : n;
  }, 0);

  const receive = async () => {
    if (!window.confirm('Add the received quantities to your stock?')) return;
    setBusy(true);
    setError('');
    try {
      const updated = await receivePurchaseOrder(id, {
        invoice_no: invoice,
        items: order.items.map((i) => ({
          item_id: i.id,
          quantity_received: rows[i.id].qty === '' ? 0 : parseInt(rows[i.id].qty, 10),
          unit_cost: rows[i.id].cost,
          batch_no: rows[i.id].batch,
          expiry_date: rows[i.id].expiry,
        })),
      });
      setOrder(updated);
      setReceiving(false);
      onChanged();
    } catch (err) {
      setError(err.message || 'Could not receive stock');
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!window.confirm('Cancel this purchase order?')) return;
    setBusy(true);
    setError('');
    try {
      setOrder(await cancelPurchaseOrder(id));
      onChanged();
    } catch (err) {
      setError(err.message || 'Could not cancel order');
    } finally {
      setBusy(false);
    }
  };

  const orderedTotal = order.items.reduce(
    (n, i) => n + toCents(i.unit_cost) * i.quantity_ordered,
    0
  );

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal po-modal" onClick={(e) => e.stopPropagation()}>
        <h2>
          {order.po_no} <span className={`status ${order.status}`}>{order.status}</span>
        </h2>

        <div className="meta-grid">
          <div><span className="muted">Supplier:</span> <strong>{order.supplier_name}</strong></div>
          <div><span className="muted">Created:</span> {new Date(order.created_at).toLocaleString()}</div>
          {order.invoice_no && <div><span className="muted">Invoice:</span> {order.invoice_no}</div>}
          {order.received_at && (
            <div><span className="muted">Received:</span> {new Date(order.received_at).toLocaleString()}</div>
          )}
          {order.notes && <div className="full-row"><span className="muted">Notes:</span> {order.notes}</div>}
        </div>

        {receiving && (
          <label className="field">
            Supplier invoice number (optional)
            <input value={invoice} onChange={(e) => setInvoice(e.target.value)} />
          </label>
        )}

        <table className="mini-table">
          <thead>
            <tr>
              <th>Product</th>
              <th className="right">Ordered</th>
              {receiving ? (
                <>
                  <th>Received</th>
                  <th>Unit cost</th>
                  <th>Batch no.</th>
                  <th>Expiry date</th>
                </>
              ) : (
                <>
                  <th className="right">Unit cost</th>
                  {isReceived && (
                    <>
                      <th className="right">Received</th>
                      <th>Batch</th>
                      <th>Expiry</th>
                    </>
                  )}
                  {!isReceived && <th className="right">Line total</th>}
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {order.items.map((i) => (
              <tr key={i.id}>
                <td>
                  {i.brand_name}
                  <div className="muted small">{i.sku}{i.pack_size ? ` · ${i.pack_size}` : ''}</div>
                </td>
                <td className="right">{i.quantity_ordered}</td>
                {receiving ? (
                  <>
                    <td>
                      <input
                        type="number"
                        min="0"
                        value={rows[i.id].qty}
                        onChange={(e) => setRow(i.id, 'qty', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={rows[i.id].cost}
                        onChange={(e) => setRow(i.id, 'cost', e.target.value)}
                      />
                    </td>
                    <td>
                      <input
                        className="wide"
                        value={rows[i.id].batch}
                        onChange={(e) => setRow(i.id, 'batch', e.target.value)}
                        placeholder="optional"
                      />
                    </td>
                    <td>
                      <input
                        className="date"
                        type="date"
                        value={rows[i.id].expiry}
                        onChange={(e) => setRow(i.id, 'expiry', e.target.value)}
                      />
                    </td>
                  </>
                ) : (
                  <>
                    <td className="right">{fmt(toCents(i.unit_cost))}</td>
                    {isReceived && (
                      <>
                        <td className="right">{i.quantity_received}</td>
                        <td>{i.batch_no || '—'}</td>
                        <td>{i.expiry_date || '—'}</td>
                      </>
                    )}
                    {!isReceived && <td className="right">{fmt(toCents(i.unit_cost) * i.quantity_ordered)}</td>}
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>

        <div className="sum-row total">
          <span>{receiving ? 'Total being received' : isReceived ? 'Total received' : 'Order total'}</span>
          <span>
            {receiving
              ? fmt(receiveTotal)
              : isReceived
                ? fmt(toCents(order.total_cost))
                : fmt(orderedTotal)}
          </span>
        </div>

        {receiving && (
          <p className="muted small">
            Leave the received quantity at 0 for items that did not arrive. Expiry date is optional but
            recommended for medicines.
          </p>
        )}

        {error && <div className="error">⚠️ {error}</div>}

        <div className="modal-actions">
          {receiving ? (
            <>
              <button className="secondary" onClick={() => setReceiving(false)} disabled={busy}>Back</button>
              <button className="btn-primary grow" onClick={receive} disabled={busy}>
                {busy ? 'Saving...' : 'Confirm & add to stock'}
              </button>
            </>
          ) : (
            <>
              <button className="secondary" onClick={onClose}>Close</button>
              {isOrdered && (
                <>
                  <button className="secondary" onClick={cancel} disabled={busy}>Cancel order</button>
                  <button className="btn-primary grow" onClick={startReceiving}>📥 Receive stock</button>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}