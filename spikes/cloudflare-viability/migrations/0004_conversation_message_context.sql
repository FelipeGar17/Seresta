ALTER TABLE conversation_expirations
  ADD COLUMN last_message_started_fresh INTEGER NOT NULL DEFAULT 1
  CHECK (last_message_started_fresh IN (0, 1));
