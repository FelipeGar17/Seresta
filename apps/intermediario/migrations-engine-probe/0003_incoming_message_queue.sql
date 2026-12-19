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
