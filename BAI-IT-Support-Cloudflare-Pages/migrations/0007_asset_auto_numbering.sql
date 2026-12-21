-- Automatic, category-specific asset numbering. Existing Asset IDs are preserved.
CREATE TABLE IF NOT EXISTS asset_code_sequences (
  category_id TEXT PRIMARY KEY REFERENCES asset_categories(id),
  prefix TEXT NOT NULL,
  last_number INTEGER NOT NULL DEFAULT 0 CHECK(last_number >= 0),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Use LAP for newly registered laptops; existing LTP Asset IDs remain unchanged.
UPDATE asset_categories SET code='LAP' WHERE id='cat-laptop' AND code='LTP';

-- Continue from the highest existing four-digit suffix in each category.
INSERT OR IGNORE INTO asset_code_sequences(category_id,prefix,last_number)
SELECT c.id,c.code,
  COALESCE(MAX(CASE
    WHEN substr(a.asset_code,-4) GLOB '[0-9][0-9][0-9][0-9]'
    THEN CAST(substr(a.asset_code,-4) AS INTEGER)
    ELSE 0
  END),0)
FROM asset_categories c
LEFT JOIN asset_items a ON a.category_id=c.id
GROUP BY c.id,c.code;
