-- =====================================================
-- STEP 1: Product catalog tables (categories + products)
-- Run:  psql -U postgres -d pos_db -f database/01_schema_catalog.sql
-- =====================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;   -- fast "search as you type"

-- ---------- CATEGORIES ----------
CREATE TABLE IF NOT EXISTS categories (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(100) NOT NULL UNIQUE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ---------- PRODUCTS ----------
CREATE TABLE IF NOT EXISTS products (
    id                    SERIAL PRIMARY KEY,
    sku                   VARCHAR(20) GENERATED ALWAYS AS ('MED-' || LPAD(id::text, 6, '0')) STORED,
    barcode               VARCHAR(64) UNIQUE,              -- filled later (scan or type)
    brand_name            VARCHAR(200) NOT NULL,
    generic_name          VARCHAR(200),
    manufacturer          VARCHAR(150),
    pack_size             VARCHAR(60),
    category_id           INTEGER REFERENCES categories(id) ON DELETE SET NULL,

    mrp                   NUMERIC(12,2) CHECK (mrp >= 0),            -- printed retail price
    selling_price         NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
    cost_price            NUMERIC(12,2) CHECK (cost_price >= 0),     -- what you pay supplier (needed for profit)
    tax_rate              NUMERIC(5,2)  NOT NULL DEFAULT 0 CHECK (tax_rate >= 0),

    stock_quantity        INTEGER NOT NULL DEFAULT 0,
    min_stock_level       INTEGER NOT NULL DEFAULT 10,               -- low-stock alert threshold

    requires_prescription BOOLEAN NOT NULL DEFAULT FALSE,
    is_active             BOOLEAN NOT NULL DEFAULT TRUE,             -- soft delete

    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_brand_trgm
    ON products USING GIN (brand_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_products_generic_trgm
    ON products USING GIN (generic_name gin_trgm_ops);