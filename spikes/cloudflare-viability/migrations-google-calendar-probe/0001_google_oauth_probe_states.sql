CREATE TABLE IF NOT EXISTS google_oauth_probe_states (
  state_hash TEXT PRIMARY KEY,
  code_verifier TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_google_oauth_probe_states_expiry
  ON google_oauth_probe_states (expires_at);
