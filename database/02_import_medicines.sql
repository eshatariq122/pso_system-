-- =====================================================
-- STEP 1b: Import the pharmacy CSV into categories + products
-- Put the CSV at:  database/data/shahan_medicines_final_noalts.csv
-- Run FROM THE pos-system FOLDER:
--   psql -U postgres -d pos_db -f database/02_import_medicines.sql
-- =====================================================

BEGIN;

-- 1) staging table that mirrors the CSV columns exactly
CREATE TEMP TABLE stg_medicines (
    brand_name            TEXT,
    generic_name          TEXT,
    manufacturer          TEXT,
    pack_size             TEXT,
    price_pkr             NUMERIC(12,2),
    price_original        NUMERIC(12,2),
    category              TEXT,
    available             BOOLEAN,
    requires_prescription BOOLEAN,
    source                TEXT,
    source_url            TEXT
);

-- 2) load the file
\copy stg_medicines FROM 'database/data/shahan_medicines_final_noalts.csv' WITH (FORMAT csv, HEADER true)

-- 3) categories (distinct, trimmed)
INSERT INTO categories (name)
SELECT DISTINCT TRIM(category)
FROM stg_medicines
WHERE category IS NOT NULL AND TRIM(category) <> ''
ON CONFLICT (name) DO NOTHING;

-- 4) products
INSERT INTO products
    (brand_name, generic_name, manufacturer, pack_size, category_id,
     mrp, selling_price, requires_prescription)
SELECT
    TRIM(s.brand_name),
    NULLIF(TRIM(s.generic_name), ''),
    NULLIF(TRIM(s.manufacturer), ''),
    NULLIF(TRIM(s.pack_size), ''),
    c.id,
    NULLIF(s.price_original, 0),
    COALESCE(s.price_pkr, 0),
    COALESCE(s.requires_prescription, FALSE)
FROM stg_medicines s
LEFT JOIN categories c ON c.name = TRIM(s.category);

COMMIT;

-- 5) quick check
SELECT (SELECT COUNT(*) FROM categories) AS categories,
       (SELECT COUNT(*) FROM products)   AS products,
       (SELECT COUNT(*) FROM products WHERE selling_price = 0) AS products_without_price;