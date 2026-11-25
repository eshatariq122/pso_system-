CREATE TABLE IF NOT EXISTS customers (
    id               SERIAL PRIMARY KEY,
    customer_no      VARCHAR(20) GENERATED ALWAYS AS ('CUS-' || LPAD(id::text, 5, '0')) STORED,
    name             VARCHAR(120) NOT NULL,
    phone            VARCHAR(30),
    email            VARCHAR(120),
    address          TEXT,
    notes            TEXT,
    membership       VARCHAR(10) NOT NULL DEFAULT 'regular' CHECK (membership IN ('regular', 'vip')),
    discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0
                     CHECK (discount_percent >= 0 AND discount_percent <= 100),
    is_active        BOOLEAN NOT NULL DEFAULT TRUE,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_no ON customers(customer_no);
-- a phone number can belong to only one active customer (makes counter lookup reliable)
CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone) WHERE is_active AND phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_customers_name_trgm ON customers USING GIN (name gin_trgm_ops);

-- link sales to customers
ALTER TABLE sales ADD COLUMN IF NOT EXISTS customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);