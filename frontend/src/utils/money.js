export const toCents = (v) => Math.round(Number(v) * 100);

export const fmt = (cents) =>
  `Rs ${(cents / 100).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

// Preview of the totals (the server recalculates and has the final say)
// loyaltyCents = value of loyalty points being used on this sale
export function calcTotals(cart, discount, loyaltyCents = 0) {
  let subtotal = 0;
  const lines = cart.map(({ product, qty }) => {
    const unit = toCents(product.selling_price);
    const lineSub = unit * qty;
    subtotal += lineSub;
    return { product, qty, unit, lineSub };
  });

  let discountCents = 0;
  const v = Number(discount.value);
  if (v > 0) {
    if (discount.type === 'percent') {
      discountCents = Math.round((subtotal * Math.min(v, 100)) / 100);
    } else {
      discountCents = Math.min(toCents(v), subtotal);
    }
  }

  const loyalty = Math.min(loyaltyCents, Math.max(0, subtotal - discountCents));
  const allDiscount = discountCents + loyalty;

  let allocated = 0;
  let tax = 0;
  lines.forEach((l, i) => {
    const d =
      i === lines.length - 1
        ? allDiscount - allocated
        : Math.round((allDiscount * l.lineSub) / subtotal);
    allocated += d;
    tax += Math.round(((l.lineSub - d) * Number(l.product.tax_rate || 0)) / 100);
  });

  return { subtotal, discountCents, loyaltyCents: loyalty, tax, total: subtotal - allDiscount + tax };
}