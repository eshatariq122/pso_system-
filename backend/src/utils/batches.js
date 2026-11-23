// Takes `qty` units out of a product's batches, earliest expiry first.
// mode 'sellable' = batches that are not expired (no expiry date counts as sellable, used last)
// mode 'expired'  = batches that are already expired
// Returns how many units were taken from batches. Any remainder comes from stock without a batch.
const MODES = {
  sellable: {
    where: '(expiry_date IS NULL OR expiry_date >= CURRENT_DATE)',
    order: 'expiry_date ASC NULLS LAST, id',
  },
  expired: {
    where: 'expiry_date < CURRENT_DATE',
    order: 'expiry_date ASC, id',
  },
};

async function takeFromBatches(client, productId, qty, mode) {
  const { where, order } = MODES[mode];
  const batches = await client.query(
    `SELECT id, quantity_remaining
     FROM product_batches
     WHERE product_id = $1 AND quantity_remaining > 0 AND ${where}
     ORDER BY ${order}
     FOR UPDATE`,
    [productId]
  );

  let left = qty;
  for (const b of batches.rows) {
    if (left <= 0) break;
    const take = Math.min(b.quantity_remaining, left);
    await client.query(
      'UPDATE product_batches SET quantity_remaining = quantity_remaining - $1 WHERE id = $2',
      [take, b.id]
    );
    left -= take;
  }
  return qty - left;
}

module.exports = { takeFromBatches };