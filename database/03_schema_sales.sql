CREATE TABLE IF NOT EXISTS sales (
    id              SERIAL PRIMARY KEY,
    invoice_no      VARCHAR(20) GENERATED ALWAYS AS ('INV-' || LPAD(id::text, 6, '0')) STORED,
    subtotal        NUMERIC(12,2) NOT NULL,
    discount_type   VARCHAR(10) CHECK (discount_type IN ('percent', 'fixed')),
    discount_value  NUMERIC(12,2),
    discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    tax_amount      NUMERIC(12,2) NOT NULL DEFAULT 0,
    total           NUMERIC(12,2) NOT NULL,
    amount_paid     NUMERIC(12,2) NOT NULL,
    change_given    NUMERIC(12,2) NOT NULL DEFAULT 0,
    status          VARCHAR(20) NOT NULL DEFAULT 'completed'
                    CHECK (status IN ('completed', 'partially_refunded', 'refunded')),
    note            TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_invoice ON sales(invoice_no);
CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at);

CREATE TABLE IF NOT EXISTS sale_items (
    id                SERIAL PRIMARY KEY,
    sale_id           INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    product_id        INTEGER REFERENCES products(id) ON DELETE SET NULL,
    sku               VARCHAR(20),
    product_name      VARCHAR(200) NOT NULL,
    quantity          INTEGER NOT NULL CHECK (quantity > 0),
    unit_price        NUMERIC(12,2) NOT NULL,
    cost_price        NUMERIC(12,2),
    tax_rate          NUMERIC(5,2) NOT NULL DEFAULT 0,
    line_subtotal     NUMERIC(12,2) NOT NULL,
    discount_amount   NUMERIC(12,2) NOT NULL DEFAULT 0,
    tax_amount        NUMERIC(12,2) NOT NULL DEFAULT 0,
    line_total        NUMERIC(12,2) NOT NULL,
    returned_quantity INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);

CREATE TABLE IF NOT EXISTS payments (
    id         SERIAL PRIMARY KEY,
    sale_id    INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
    method     VARCHAR(20) NOT NULL CHECK (method IN ('cash', 'card', 'bank_transfer', 'wallet')),
    amount     NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_sale ON payments(sale_id);