CREATE TABLE IF NOT EXISTS suppliers (
    id             SERIAL PRIMARY KEY,
    name           VARCHAR(150) NOT NULL,
    contact_person VARCHAR(100),
    phone          VARCHAR(40),
    email          VARCHAR(120),
    address        TEXT,
    notes          TEXT,
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- supplier names must be unique among active suppliers (case-insensitive)
CREATE UNIQUE INDEX IF NOT EXISTS idx_suppliers_name ON suppliers (LOWER(name)) WHERE is_active;

CREATE TABLE IF NOT EXISTS purchase_orders (
    id          SERIAL PRIMARY KEY,
    po_no       VARCHAR(20) GENERATED ALWAYS AS ('PO-' || LPAD(id::text, 6, '0')) STORED,
    supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
    status      VARCHAR(20) NOT NULL DEFAULT 'ordered'
                CHECK (status IN ('ordered', 'received', 'cancelled')),
    invoice_no  VARCHAR(60),
    notes       TEXT,
    total_cost  NUMERIC(12,2) NOT NULL DEFAULT 0,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    received_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_po_no ON purchase_orders(po_no);
CREATE INDEX IF NOT EXISTS idx_po_supplier ON purchase_orders(supplier_id);
CREATE INDEX IF NOT EXISTS idx_po_status ON purchase_orders(status);

CREATE TABLE IF NOT EXISTS purchase_order_items (
    id                SERIAL PRIMARY KEY,
    purchase_order_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    product_id        INTEGER NOT NULL REFERENCES products(id),
    quantity_ordered  INTEGER NOT NULL CHECK (quantity_ordered > 0),
    unit_cost         NUMERIC(12,2) NOT NULL CHECK (unit_cost >= 0),
    quantity_received INTEGER NOT NULL DEFAULT 0 CHECK (quantity_received >= 0),
    batch_no          VARCHAR(60),
    expiry_date       DATE
);

CREATE INDEX IF NOT EXISTS idx_po_items_po ON purchase_order_items(purchase_order_id);
CREATE INDEX IF NOT EXISTS idx_po_items_product ON purchase_order_items(product_id);

-- every delivery of a medicine becomes a batch (used for expiry tracking)
CREATE TABLE IF NOT EXISTS product_batches (
    id                     SERIAL PRIMARY KEY,
    product_id             INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    batch_no               VARCHAR(60),
    expiry_date            DATE,
    quantity_received      INTEGER NOT NULL CHECK (quantity_received > 0),
    quantity_remaining     INTEGER NOT NULL CHECK (quantity_remaining >= 0),
    cost_price             NUMERIC(12,2),
    purchase_order_item_id INTEGER REFERENCES purchase_order_items(id) ON DELETE SET NULL,
    received_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_batches_product ON product_batches(product_id, expiry_date);
CREATE INDEX IF NOT EXISTS idx_batches_expiry ON product_batches(expiry_date) WHERE quantity_remaining > 0;