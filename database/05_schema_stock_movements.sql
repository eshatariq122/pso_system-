CREATE TABLE IF NOT EXISTS stock_movements (
    id              SERIAL PRIMARY KEY,
    product_id      INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    movement_type   VARCHAR(20) NOT NULL
                    CHECK (movement_type IN ('opening', 'sale', 'refund_return', 'adjustment', 'purchase')),
    quantity_change INTEGER NOT NULL CHECK (quantity_change <> 0),
    stock_after     INTEGER NOT NULL CHECK (stock_after >= 0),
    reason          TEXT,
    reference_type  VARCHAR(20),
    reference_id    INTEGER,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_movements_product ON stock_movements(product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_movements_created ON stock_movements(created_at);
CREATE INDEX IF NOT EXISTS idx_movements_type ON stock_movements(movement_type);

-- One "opening balance" row per product that currently has stock (runs only if the table is empty)
INSERT INTO stock_movements (product_id, movement_type, quantity_change, stock_after, reason)
SELECT id, 'opening', stock_quantity, stock_quantity, 'Opening balance (history starts here)'
FROM products
WHERE stock_quantity > 0
  AND NOT EXISTS (SELECT 1 FROM stock_movements);