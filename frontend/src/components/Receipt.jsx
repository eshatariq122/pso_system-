import { createPortal } from 'react-dom';
import { SHOP } from '../config';
import { fmt, toCents } from '../utils/money';

const METHOD_LABELS = {
  cash: 'Cash',
  card: 'Card',
  bank_transfer: 'Bank transfer',
  wallet: 'Wallet',
};

// The receipt itself (looks like a 80mm thermal printer slip)
export default function Receipt({ sale }) {
  const date = new Date(sale.created_at).toLocaleString();
  const discountLabel =
    sale.discount_type === 'percent' ? ` (${Number(sale.discount_value)}%)` : '';

  return (
    <div className="receipt">
      <div className="r-center">
        <div className="r-shop">{SHOP.name}</div>
        {SHOP.address && <div>{SHOP.address}</div>}
        {SHOP.phone && <div>Tel: {SHOP.phone}</div>}
      </div>

      <hr />
      <div className="r-row"><span>Invoice</span><span>{sale.invoice_no}</span></div>
      <div className="r-row"><span>Date</span><span>{date}</span></div>
      {sale.customer_name && (
        <div className="r-row"><span>Customer</span><span>{sale.customer_name}</span></div>
      )}
      <hr />

      {sale.items.map((item) => (
        <div className="r-item" key={item.id}>
          <div>{item.product_name}</div>
          <div className="r-row">
            <span>{item.quantity} x {fmt(toCents(item.unit_price))}</span>
            <span>{fmt(toCents(item.line_subtotal))}</span>
          </div>
        </div>
      ))}

      <hr />
      <div className="r-row"><span>Subtotal</span><span>{fmt(toCents(sale.subtotal))}</span></div>
      {Number(sale.discount_amount) > 0 && (
        <div className="r-row">
          <span>Discount{discountLabel}</span>
          <span>- {fmt(toCents(sale.discount_amount))}</span>
        </div>
      )}
            {Number(sale.loyalty_discount) > 0 && (
        <div className="r-row">
          <span>Points used ({sale.points_redeemed})</span>
          <span>- {fmt(toCents(sale.loyalty_discount))}</span>
        </div>
      )}
      {Number(sale.tax_amount) > 0 && (
        <div className="r-row"><span>Tax</span><span>{fmt(toCents(sale.tax_amount))}</span></div>
      )}
      <div className="r-row r-total"><span>TOTAL</span><span>{fmt(toCents(sale.total))}</span></div>

      <hr />
      {sale.payments.map((p) => (
        <div className="r-row" key={p.id}>
          <span>{METHOD_LABELS[p.method] || p.method}</span>
          <span>{fmt(toCents(p.amount))}</span>
        </div>
      ))}

            {Number(sale.credit_amount) > 0 && (
        <div className="r-row">
          <span>On account (pay later)</span>
          <span>{fmt(toCents(sale.credit_amount))}</span>
        </div>
      )}
      {Number(sale.change_given) > 0 && (
        <div className="r-row"><span>Change</span><span>{fmt(toCents(sale.change_given))}</span></div>
      )}

            {sale.refunds && sale.refunds.length > 0 && (
        <>
          <hr />
          <div className="r-banner">
            {sale.status === 'refunded' ? 'FULLY REFUNDED' : 'PARTIALLY REFUNDED'}
          </div>
          {sale.refunds.map((r) => (
            <div key={r.id}>
              <div className="r-row">
                <span>{r.refund_no}</span>
                <span>- {fmt(toCents(r.total_refund))}</span>
              </div>
              {r.items.map((i) => (
                <div className="r-sub" key={i.id}>{i.quantity} x {i.product_name}</div>
              ))}
            </div>
          ))}
        </>
      )}

            {sale.points_earned > 0 && (
        <>
          <hr />
          <div className="r-center">⭐ You earned {sale.points_earned} loyalty points</div>
        </>
      )}

            {sale.points_earned > 0 && (
        <>
          <hr />
          <div className="r-center">⭐ You earned {sale.points_earned} loyalty points</div>
        </>
      )}

           {sale.points_earned > 0 && (
        <>
          <hr />
          <div className="r-center">⭐ You earned {sale.points_earned} loyalty points</div>
        </>
      )}

      <hr />
      <div className="r-center">{SHOP.footer}</div>
    </div>
  );
}

// Hidden on screen; it is the only thing that shows when you press Print
export function PrintableReceipt({ sale }) {
  return createPortal(
    <div className="receipt-print">
      <Receipt sale={sale} />
    </div>,
    document.body
  );
}