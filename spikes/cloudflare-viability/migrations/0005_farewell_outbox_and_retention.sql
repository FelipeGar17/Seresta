CREATE INDEX IF NOT EXISTS idx_webhook_messages_received_at
  ON webhook_messages (received_at);

CREATE TABLE IF NOT EXISTS conversation_farewells (
  conversation_id TEXT NOT NULL,
  generation INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('pending', 'submitted', 'failed', 'uncertain')
  ),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  next_attempt_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_error_code TEXT,
  PRIMARY KEY (conversation_id, generation)
);

CREATE INDEX IF NOT EXISTS idx_conversation_farewells_due
  ON conversation_farewells (status, next_attempt_at);
