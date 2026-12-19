CREATE TABLE conversation_farewells_new (
  conversation_id TEXT NOT NULL,
  generation INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('pending', 'sending', 'submitted', 'failed', 'uncertain')
  ),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  next_attempt_at INTEGER NOT NULL,
  claim_token TEXT,
  lease_expires_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_error_code TEXT,
  PRIMARY KEY (conversation_id, generation),
  CHECK (
    (status = 'sending' AND claim_token IS NOT NULL AND
     lease_expires_at IS NOT NULL)
    OR
    (status != 'sending' AND claim_token IS NULL AND
     lease_expires_at IS NULL)
  )
);

INSERT INTO conversation_farewells_new
  (conversation_id, generation, status, attempts, next_attempt_at,
   created_at, updated_at, last_error_code)
SELECT conversation_id, generation, status, attempts, next_attempt_at,
       created_at, updated_at, last_error_code
FROM conversation_farewells;

DROP TABLE conversation_farewells;

ALTER TABLE conversation_farewells_new
  RENAME TO conversation_farewells;

CREATE INDEX idx_conversation_farewells_due
  ON conversation_farewells (status, next_attempt_at);

CREATE INDEX idx_conversation_farewells_lease
  ON conversation_farewells (status, lease_expires_at);
