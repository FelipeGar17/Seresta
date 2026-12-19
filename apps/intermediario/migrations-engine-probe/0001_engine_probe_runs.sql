CREATE TABLE IF NOT EXISTS engine_probe_runs (
  message_id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  recorded_at TEXT NOT NULL
);
