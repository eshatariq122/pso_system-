CREATE TABLE IF NOT EXISTS shifts (
    id            SERIAL PRIMARY KEY,
    user_id       INTEGER NOT NULL REFERENCES users(id),
    opened_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    opening_cash  NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
    closed_at     TIMESTAMPTZ,
    closed_by     INTEGER REFERENCES users(id),
    counted_cash  NUMERIC(12,2) CHECK (counted_cash >= 0),
    expected_cash NUMERIC(12,2),
    difference    NUMERIC(12,2),           -- counted minus expected (negative = short)
    notes         TEXT,
    status        VARCHAR(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed'))
);

-- a person can only have one open shift at a time
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open_shift_per_user ON shifts(user_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_shifts_opened ON shifts(opened_at DESC);

-- tie money to the shift it happened in
ALTER TABLE sales ADD COLUMN IF NOT EXISTS shift_id INTEGER REFERENCES shifts(id) ON DELETE SET NULL;
ALTER TABLE refunds ADD COLUMN IF NOT EXISTS shift_id INTEGER REFERENCES shifts(id) ON DELETE SET NULL;
ALTER TABLE credit_transactions ADD COLUMN IF NOT EXISTS shift_id INTEGER REFERENCES shifts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_sales_shift ON sales(shift_id);

-- clock in / clock out
CREATE TABLE IF NOT EXISTS attendance (
    id        SERIAL PRIMARY KEY,
    user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    clock_in  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    clock_out TIMESTAMPTZ,
    note      TEXT,
    CHECK (clock_out IS NULL OR clock_out >= clock_in)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_open_attendance ON attendance(user_id) WHERE clock_out IS NULL;
CREATE INDEX IF NOT EXISTS idx_attendance_in ON attendance(clock_in DESC);