ALTER TABLE customers ADD COLUMN IF NOT EXISTS loyalty_points INTEGER NOT NULL DEFAULT 0 CHECK (loyalty_points >= 0);

-- every change to a customer's points is recorded here
CREATE TABLE IF NOT EXISTS loyalty_transactions (
    id            SERIAL PRIMARY KEY,
    customer_id   INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    sale_id       INTEGER REFERENCES sales(id) ON DELETE SET NULL,
    type          VARCHAR(20) NOT NULL
                  CHECK (type IN ('earn', 'redeem', 'refund_reversal', 'refund_return', 'adjustment')),
    points        INTEGER NOT NULL CHECK (points <> 0),
    balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
    note          TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_loyalty_customer ON loyalty_transactions(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_loyalty_sale ON loyalty_transactions(sale_id);

-- the rules (always exactly one row)
CREATE TABLE IF NOT EXISTS loyalty_settings (
    id                INTEGER PRIMARY KEY CHECK (id = 1),
    enabled           BOOLEAN NOT NULL DEFAULT TRUE,
    spend_per_point   NUMERIC(10,2) NOT NULL DEFAULT 100 CHECK (spend_per_point > 0),
    rs_per_point      NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (rs_per_point > 0),
    min_redeem_points INTEGER NOT NULL DEFAULT 100 CHECK (min_redeem_points >= 0),
    vip_multiplier    NUMERIC(4,2) NOT NULL DEFAULT 2 CHECK (vip_multiplier >= 1)
);

INSERT INTO loyalty_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- remember on each sale what points did
ALTER TABLE sales ADD COLUMN IF NOT EXISTS loyalty_discount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS points_redeemed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS points_earned INTEGER NOT NULL DEFAULT 0;