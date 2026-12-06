CREATE TABLE IF NOT EXISTS expenses (
    id           SERIAL PRIMARY KEY,
    expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
    category     VARCHAR(60) NOT NULL,
    description  TEXT,
    amount       NUMERIC(12,2) NOT NULL CHECK (amount > 0),
    created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category);