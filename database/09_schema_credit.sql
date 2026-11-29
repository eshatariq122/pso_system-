-- how much each customer may owe, and what they owe right now
ALTER TABLE customers ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0);
ALTER TABLE customers ADD COLUMN IF NOT EXISTS balance_due  NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (balance_due >= 0);

-- per sale: how much went on account, and how much of it has been paid off
ALTER TABLE sales ADD COLUMN IF NOT EXISTS credit_amount  NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (credit_amount >= 0);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS credit_settled NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (credit_settled >= 0);

DO $$
BEGIN
  ALTER TABLE sales ADD CONSTRAINT sales_credit_settled_check CHECK (credit_settled <= credit_amount);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- refunds of credit sales first reduce the amount owed
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS credit_offset NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (credit_offset >= 0);

-- the account statement: every credit sale, payment and refund
CREATE TABLE IF NOT EXISTS credit_transactions (
    id            SERIAL PRIMARY KEY,
    customer_id   INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    sale_id       INTEGER REFERENCES sales(id) ON DELETE SET NULL,
    type          VARCHAR(20) NOT NULL CHECK (type IN ('sale', 'payment', 'refund')),
    amount        NUMERIC(12,2) NOT NULL CHECK (amount <> 0),   -- + owes more, − owes less
    balance_after NUMERIC(12,2) NOT NULL CHECK (balance_after >= 0),
    method        VARCHAR(20),
    note          TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_credit_customer ON credit_transactions(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_unpaid ON sales(customer_id, created_at) WHERE credit_amount > credit_settled;