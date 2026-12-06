CREATE TABLE IF NOT EXISTS conversation_expirations (
  conversation_id TEXT PRIMARY KEY,
  generation INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('active', 'closed')),
  strategy TEXT NOT NULL CHECK (strategy IN ('cron', 'workflow'))
);

CREATE INDEX IF NOT EXISTS idx_conversation_expirations_due
  ON conversation_expirations (strategy, state, expires_at);
