CREATE TABLE IF NOT EXISTS last_business_by_customer (
  customer_key TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_last_business_by_customer_expires_at
  ON last_business_by_customer (expires_at);
