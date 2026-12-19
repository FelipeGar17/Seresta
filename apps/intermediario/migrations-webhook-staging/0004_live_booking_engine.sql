CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  state TEXT NOT NULL,
  expires_at TEXT,
  updated_at TEXT NOT NULL,
  payload TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS conversations_by_contact
  ON conversations (business_id, contact_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS reservations (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  status TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  barber_id TEXT,
  created_at TEXT NOT NULL,
  cancelled_at TEXT,
  payload TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS reservations_by_contact
  ON reservations (business_id, contact_id, status, starts_at);

CREATE INDEX IF NOT EXISTS reservations_by_business_interval
  ON reservations (business_id, status, starts_at, ends_at, barber_id);

CREATE INDEX IF NOT EXISTS cancelled_reservations_by_date
  ON reservations (status, cancelled_at);

CREATE TABLE IF NOT EXISTS incoming_messages (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id TEXT NOT NULL UNIQUE,
  business_id TEXT NOT NULL,
  contact_id TEXT NOT NULL,
  whatsapp_id TEXT,
  customer_phone TEXT,
  body TEXT NOT NULL,
  received_at TEXT NOT NULL,
  status TEXT NOT NULL,
  reply TEXT,
  failed_attempts INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS incoming_messages_by_contact
  ON incoming_messages (contact_id, sequence, status);
