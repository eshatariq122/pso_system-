import { useState, useEffect, useRef, useMemo } from 'react';
import { getProducts, getProductByBarcode, createSale, getLoyaltySettings, getCurrentShift } from '../api';
import { useAuth } from './AuthContext';
import useDebounce from '../hooks/useDebounce';
import { PrintableReceipt } from './Receipt';
import CustomerPicker from './CustomerPicker';
import { calcTotals, fmt, toCents } from '../utils/money';

const METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'wallet', label: 'Wallet' },
];

export default function PosPage() {
      const { user } = useAuth();
  const [hasShift, setHasShift] = useState(true); // cashiers must open a shift before selling
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [cart, setCart] = useState([]);
  const [discount, setDiscount] = useState({ type: 'percent', value: '' });
  const [method, setMethod] = useState('cash');
  const [tendered, setTendered] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(null);
  const [customer, setCustomer] = useState(null);
  const [loyalty, setLoyalty] = useState(null); // loyalty rules from the server
  const [pointsToUse, setPointsToUse] = useState('');
  const [payLater, setPayLater] = useState(false); // put (part of) the sale on the customer's account

  const searchRef = useRef(null);
  const cartRef = useRef([]); // always holds the newest cart, so fast scans are never lost
  const debouncedSearch = useDebounce(search, 250);

  // ---------- live search ----------
  useEffect(() => {
    if (!debouncedSearch.trim()) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    getProducts({ search: debouncedSearch.trim(), page: 1, limit: 12 }, controller.signal)
      .then((r) => setResults(r.data))
      .catch(() => {});
    return () => controller.abort();
  }, [debouncedSearch]);

  // does this cashier have an open shift (till)?
  useEffect(() => {
    getCurrentShift()
      .then((r) => setHasShift(!!r.shift))
      .catch(() => {});
  }, []);

  // loyalty rules (earn rate, point value...)
  useEffect(() => {
    getLoyaltySettings().then(setLoyalty).catch(() => {});
  }, []);

  // ---------- cart helpers ----------
  const updateCart = (next) => {
    cartRef.current = next;
    setCart(next);
  };

  const addToCart = (product) => {
    setError('');
    if (Number(product.selling_price) <= 0) {
      setMessage(`${product.brand_name} has no price set`);
      return;
    }
    const current = cartRef.current;
    const existing = current.find((i) => i.product.id === product.id);
    const newQty = (existing ? existing.qty : 0) + 1;
    if (newQty > product.stock_quantity) {
      setMessage(`Only ${product.stock_quantity} in stock for ${product.brand_name}`);
      return;
    }
    setMessage('');
    updateCart(
      existing
        ? current.map((i) => (i.product.id === product.id ? { ...i, qty: newQty } : i))
        : [...current, { product, qty: 1 }]
    );
  };

  const changeQty = (id, qty) => {
    if (!Number.isInteger(qty)) return;
    updateCart(
      cartRef.current.map((i) =>
        i.product.id === id
          ? { ...i, qty: Math.max(1, Math.min(qty, i.product.stock_quantity)) }
          : i
      )
    );
  };

  const removeItem = (id) => updateCart(cartRef.current.filter((i) => i.product.id !== id));

  const clearSale = () => {
    updateCart([]);
    setCustomer(null);
    setPointsToUse('');
    setPayLater(false);
    setDiscount({ type: 'percent', value: '' });
    setMethod('cash');
    setTendered('');
    setError('');
    setMessage('');
  };

  // choosing a customer applies their usual discount; removing them takes it off again
  const selectCustomer = (c) => {
    if (c && Number(c.discount_percent) > 0) {
      setDiscount({ type: 'percent', value: String(Number(c.discount_percent)) });
    } else if (!c && customer) {
      const own = String(Number(customer.discount_percent));
      if (discount.type === 'percent' && discount.value === own) {
        setDiscount({ type: 'percent', value: '' });
      }
    }
    setCustomer(c);
    setPointsToUse('');
    setPayLater(false);
    setTendered('');
  };

  // ---------- barcode scan / Enter key ----------
  const handleKeyDown = async (e) => {
    if (e.key !== 'Enter') return;
    const code = search.trim();
    if (!code) return;
    e.preventDefault();
    try {
      const product = await getProductByBarcode(code);
      addToCart(product);
      setSearch('');
      setResults([]);
    } catch {
      if (results.length === 1) {
        addToCart(results[0]);
        setSearch('');
        setResults([]);
      } else {
        setMessage(`No product found for "${code}"`);
      }
    }
  };

  // ---------- totals ----------
  const baseTotals = useMemo(() => calcTotals(cart, discount), [cart, discount]);

  // loyalty points the customer can use on this sale
  const loyaltyOn = !!(loyalty && loyalty.enabled && customer);
  const rsPerPoint = loyalty ? Number(loyalty.rs_per_point) : 1;
  const minRedeem = loyalty ? loyalty.min_redeem_points : 0;
  const pointsAvailable = customer ? customer.loyalty_points || 0 : 0;
  const maxPoints = loyaltyOn
    ? Math.max(
        0,
        Math.min(
          pointsAvailable,
          Math.floor((baseTotals.subtotal - baseTotals.discountCents - 1) / (rsPerPoint * 100))
        )
      )
    : 0;
  const pointsEntered = Math.max(parseInt(pointsToUse, 10) || 0, 0);
  const pointsInvalid = pointsEntered > 0 && (pointsEntered > maxPoints || pointsEntered < minRedeem);
  const usePoints = pointsInvalid ? 0 : pointsEntered;

  const totals = useMemo(
    () => calcTotals(cart, discount, Math.round(usePoints * rsPerPoint * 100)),
    [cart, discount, usePoints, rsPerPoint]
  );

  const earnPreview = loyaltyOn
    ? Math.floor(
        (totals.total / 100 / Number(loyalty.spend_per_point)) *
          (customer.membership === 'vip' ? Number(loyalty.vip_multiplier) : 1)
      )
    : 0;
  const discountValue = Number(discount.value);
  const discountInvalid =
    discountValue > 0 &&
    ((discount.type === 'percent' && discountValue > 100) ||
      (discount.type === 'fixed' && toCents(discountValue) > totals.subtotal));

  const paymentCents = method === 'cash' ? toCents(tendered || 0) : totals.total;
  const changeCents = paymentCents - totals.total;

  // credit: pay part (or nothing) now, and the rest goes on the customer's account
  const creditAllowed = !!customer && Number(customer.credit_limit) > 0;
  const owedCents = customer ? toCents(customer.balance_due) : 0;
  const limitCents = customer ? toCents(customer.credit_limit) : 0;
  const payNowCents = toCents(tendered || 0);
  const creditCents = payLater ? Math.max(0, totals.total - payNowCents) : 0;
  const creditError = !payLater
    ? ''
    : payNowCents >= totals.total
      ? 'The customer is paying everything now. Switch to "Pay now".'
      : owedCents + creditCents > limitCents
        ? `Over the credit limit (available ${fmt(Math.max(0, limitCents - owedCents))})`
        : '';

  const canCheckout = payLater
    ? cart.length > 0 && !discountInvalid && !pointsInvalid && !creditError && !submitting
    : cart.length > 0 && !discountInvalid && !pointsInvalid && paymentCents >= totals.total && !submitting;

  // ---------- checkout ----------
  const checkout = async () => {
    setSubmitting(true);
    setError('');
    try {
      const body = {
        items: cart.map((i) => ({ product_id: i.product.id, quantity: i.qty })),
        payments: payLater
          ? payNowCents > 0
            ? [{ method, amount: payNowCents / 100 }]
            : []
          : [{ method, amount: paymentCents / 100 }],
        customer_id: customer ? customer.id : null,
      };
      if (payLater) body.on_credit = true;
      if (discountValue > 0) body.discount = { type: discount.type, value: discountValue };
      if (usePoints > 0) body.redeem_points = usePoints;
      const sale = await createSale(body);
      setCompleted(sale);
      clearSale();
    } catch (err) {
      setError(err.message || 'Checkout failed');
    } finally {
      setSubmitting(false);
    }
  };

  const startNewSale = () => {
    setCompleted(null);
    setSearch('');
    setTimeout(() => searchRef.current?.focus(), 0);
  };

  return (
    <div className="page pos-layout">
      {/* ---------- LEFT: find products ---------- */}
      <section>
        <input
          ref={searchRef}
          className="pos-search"
          type="text"
          placeholder="🔍 Scan barcode or search medicine, then press Enter..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={handleKeyDown}
          autoFocus
        />
        {message && <div className="notice">{message}</div>}

                {user.role === 'cashier' && !hasShift && (
          <div className="notice">
            ⚠️ You have not opened your shift yet. Open the <strong>Shift</strong> tab and enter your starting cash before selling.
          </div>
        )}

        <div className="results">
          {results.map((p) => {
            const noStock = p.stock_quantity <= 0;
            const noPrice = Number(p.selling_price) <= 0;
            return (
              <button
                key={p.id}
                className="result"
                onClick={() => addToCart(p)}
                disabled={noStock || noPrice}
              >
                <div>
                  <strong>{p.brand_name}</strong>
                  {p.requires_prescription && <span className="badge">Rx</span>}
                  <div className="muted small">
                    {[p.generic_name, p.pack_size].filter(Boolean).join(' · ') || '—'}
                  </div>
                </div>
                <div className="right">
                  <div>{noPrice ? 'No price' : fmt(toCents(p.selling_price))}</div>
                  <div className={`small ${noStock ? 'danger' : 'muted'}`}>
                    {noStock ? 'Out of stock' : `${p.stock_quantity} in stock`}
                  </div>
                </div>
              </button>
            );
          })}
          {!results.length && (
            <div className="empty">
              {search.trim() ? 'No matches yet...' : 'Search or scan a product to start a sale'}
            </div>
          )}
        </div>
      </section>

      {/* ---------- RIGHT: cart ---------- */}
      <aside className="cart">
        <div className="cart-head">
          <h2>🛒 Cart ({cart.reduce((n, i) => n + i.qty, 0)})</h2>
          {cart.length > 0 && (
            <button className="link" onClick={clearSale}>
              Clear
            </button>
          )}
        </div>

        <CustomerPicker customer={customer} onChange={selectCustomer} />

        <div className="cart-items">
          {cart.map(({ product, qty }) => (
            <div className="cart-row" key={product.id}>
              <div className="cart-name">
                <strong>{product.brand_name}</strong>
                <div className="muted small">{fmt(toCents(product.selling_price))} each</div>
              </div>
              <div className="qty">
                <button onClick={() => changeQty(product.id, qty - 1)} disabled={qty <= 1}>
                  −
                </button>
                <input
                  type="number"
                  min="1"
                  value={qty}
                  onChange={(e) => changeQty(product.id, parseInt(e.target.value, 10))}
                />
                <button
                  onClick={() => changeQty(product.id, qty + 1)}
                  disabled={qty >= product.stock_quantity}
                >
                  +
                </button>
              </div>
              <div className="line-total">{fmt(toCents(product.selling_price) * qty)}</div>
              <button className="remove" onClick={() => removeItem(product.id)} title="Remove">
                ✕
              </button>
            </div>
          ))}
          {cart.length === 0 && <div className="empty">Cart is empty</div>}
        </div>

        {cart.length > 0 && (
          <div className="checkout">
            <div className="discount-row">
              <label>Discount</label>
              <select
                value={discount.type}
                onChange={(e) => setDiscount({ ...discount, type: e.target.value })}
              >
                <option value="percent">%</option>
                <option value="fixed">Rs</option>
              </select>
              <input
                type="number"
                min="0"
                placeholder="0"
                value={discount.value}
                onChange={(e) => setDiscount({ ...discount, value: e.target.value })}
              />
            </div>
            {discountInvalid && <div className="error small">Discount is too large</div>}

            {loyaltyOn && (
              <div className="points-row">
                {pointsAvailable >= minRedeem ? (
                  <>
                    <div className="small">
                      ⭐ {pointsAvailable} points (worth {fmt(Math.round(pointsAvailable * rsPerPoint * 100))})
                    </div>
                    <div className="discount-row">
                      <label>Use points</label>
                      <input
                        type="number"
                        min="0"
                        placeholder={`min ${minRedeem}`}
                        value={pointsToUse}
                        onChange={(e) => setPointsToUse(e.target.value)}
                      />
                      <button
                        className="link"
                        onClick={() => setPointsToUse(String(maxPoints))}
                        disabled={maxPoints < minRedeem}
                      >
                        Max
                      </button>
                    </div>
                    {pointsInvalid && (
                      <div className="error small">
                        {maxPoints < minRedeem
                          ? 'Not enough on this bill to use points'
                          : `Use between ${minRedeem} and ${maxPoints} points`}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="muted small">
                    ⭐ {pointsAvailable} points (needs {minRedeem} to use)
                  </div>
                )}
              </div>
            )}

            <div className="sum-row"><span>Subtotal</span><span>{fmt(totals.subtotal)}</span></div>
            {totals.discountCents > 0 && (
              <div className="sum-row"><span>Discount</span><span>− {fmt(totals.discountCents)}</span></div>
            )}
            {totals.loyaltyCents > 0 && (
              <div className="sum-row"><span>Points ({usePoints})</span><span>− {fmt(totals.loyaltyCents)}</span></div>
            )}
            {totals.tax > 0 && (
              <div className="sum-row"><span>Tax</span><span>{fmt(totals.tax)}</span></div>
            )}
            <div className="sum-row total"><span>Total</span><span>{fmt(totals.total)}</span></div>
            {earnPreview > 0 && <div className="muted small">⭐ This sale earns {earnPreview} points</div>}

            {creditAllowed && (
              <div className="pay-mode">
                <button
                  className={!payLater ? 'active' : ''}
                  onClick={() => { setPayLater(false); setTendered(''); }}
                >
                  Pay now
                </button>
                <button
                  className={payLater ? 'active' : ''}
                  onClick={() => { setPayLater(true); setTendered(''); }}
                >
                  Pay later (credit)
                </button>
              </div>
            )}

            <div className="methods">
              {METHODS.map((m) => (
                <button
                  key={m.value}
                  className={method === m.value ? 'active' : ''}
                  onClick={() => setMethod(m.value)}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {payLater && (
              <div className="credit-box">
                <div className="discount-row">
                  <label>Pay now</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="0 = nothing now"
                    value={tendered}
                    onChange={(e) => setTendered(e.target.value)}
                  />
                </div>
                <div className="sum-row"><span>On account</span><strong>{fmt(creditCents)}</strong></div>
                <div className="muted small">
                  Owes {fmt(owedCents)} · limit {fmt(limitCents)} · after this sale {fmt(owedCents + creditCents)}
                </div>
                {creditError && <div className="error small">{creditError}</div>}
              </div>
            )}

            {!payLater && method === 'cash' && (
              <>
                <div className="discount-row">
                  <label>Received</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="Amount given by customer"
                    value={tendered}
                    onChange={(e) => setTendered(e.target.value)}
                  />
                  <button className="link" onClick={() => setTendered(String(totals.total / 100))}>
                    Exact
                  </button>
                </div>
                {tendered !== '' && (
                  <div className={`sum-row ${changeCents < 0 ? 'danger' : ''}`}>
                    <span>{changeCents < 0 ? 'Still due' : 'Change'}</span>
                    <span>{fmt(Math.abs(changeCents))}</span>
                  </div>
                )}
              </>
            )}

            {error && <div className="error">⚠️ {error}</div>}

            <button className="pay" onClick={checkout} disabled={!canCheckout}>
              {submitting
                ? 'Processing...'
                : payLater
                  ? `Put ${fmt(creditCents)} on account`
                  : `Complete sale · ${fmt(totals.total)}`}
            </button>
          </div>
        )}
      </aside>

      {/* ---------- sale finished ---------- */}
      {completed && (
        <div className="overlay">
          <div className="modal">
            <div className="tick">✅</div>
            <h2>Sale complete</h2>
            <p className="muted">{completed.invoice_no}</p>
            {completed.customer_name && <p className="muted">👤 {completed.customer_name}</p>}
            {completed.points_redeemed > 0 && (
              <p className="muted">Used {completed.points_redeemed} points ({fmt(toCents(completed.loyalty_discount))})</p>
            )}
            {Number(completed.credit_amount) > 0 && (
              <p className="muted">
                🧾 {fmt(toCents(completed.credit_amount))} put on account (now owes {fmt(toCents(completed.customer_balance))})
              </p>
            )}
            {completed.points_earned > 0 && (
              <p className="muted">⭐ +{completed.points_earned} points earned (balance {completed.customer_points})</p>
            )}
            <div className="sum-row"><span>Total</span><strong>{fmt(toCents(completed.total))}</strong></div>
            <div className="sum-row"><span>Paid</span><span>{fmt(toCents(completed.amount_paid))}</span></div>
            {Number(completed.change_given) > 0 && (
              <div className="sum-row total">
                <span>Change to give</span>
                <span>{fmt(toCents(completed.change_given))}</span>
              </div>
            )}
            <button className="secondary" onClick={() => window.print()}>
              🖨 Print receipt
            </button>
            <button className="pay" onClick={startNewSale} autoFocus>
              New sale
            </button>
          </div>
          <PrintableReceipt sale={completed} />
        </div>
      )}
    </div>
  );
}