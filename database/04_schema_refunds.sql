-- how much of each sale line has already been given back
ALTER TABLE sale_items ADD COLUMN IF NOT EXISTS refunded_amount NUMERIC(12,2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS refunds (
    id           SERIAL PRIMARY KEY,
    refund_no    VARCHAR(20) GENERATED ALWAYS AS ('REF-' || LPAD(id::text, 6, '0')) STORED,
    sale_id      INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    total_refund NUMERIC(12,2) NOT NULL CHECK (total_refund >= 0),
    method       VARCHAR(20) NOT NULL CHECK (method IN ('cash', 'card', 'bank_transfer', 'wallet')),
    reason       TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_refunds_no ON refunds(refund_no);
CREATE INDEX IF NOT EXISTS idx_refunds_sale ON refunds(sale_id);
CREATE INDEX IF NOT EXISTS idx_refunds_created ON refunds(created_at);

CREATE TABLE IF NOT EXISTS refund_items (
    id           SERIAL PRIMARY KEY,
    refund_id    INTEGER NOT NULL REFERENCES refunds(id) ON DELETE CASCADE,
    sale_item_id INTEGER NOT NULL REFERENCES sale_items(id) ON DELETE CASCADE,
    product_id   INTEGER REFERENCES products(id) ON DELETE SET NULL,
    quantity     INTEGER NOT NULL CHECK (quantity > 0),
    amount       NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
    restocked    BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX IF NOT EXISTS idx_refund_items_refund ON refund_items(refund_id);s