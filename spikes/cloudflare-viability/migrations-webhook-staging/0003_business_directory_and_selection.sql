CREATE TABLE IF NOT EXISTS business_directory (
  business_id TEXT PRIMARY KEY NOT NULL,
  routing_code TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL,
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_directory_active_city
  ON business_directory (active, city);

CREATE TABLE IF NOT EXISTS business_selection_by_customer (
  customer_key TEXT PRIMARY KEY NOT NULL,
  state_json TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_business_selection_expires_at
  ON business_selection_by_customer (expires_at);
