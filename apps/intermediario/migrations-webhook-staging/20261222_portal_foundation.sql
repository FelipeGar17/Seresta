-- Migración Carril B (Portal Propietarios, Auth Global y Modalidades Seresta)
-- No modifica tablas del Carril A; vincula negocios mediante owner_businesses.

CREATE TABLE IF NOT EXISTS owner_accounts (
  owner_id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  phone_e164 TEXT,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  preferred_modality TEXT NOT NULL DEFAULT 'intermediaria'
    CHECK (preferred_modality IN ('local', 'intermediaria', 'seresta')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS owner_sessions (
  session_id_hash TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES owner_accounts(owner_id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_owner_sessions_owner_id
  ON owner_sessions (owner_id);

CREATE INDEX IF NOT EXISTS idx_owner_sessions_expires_at
  ON owner_sessions (expires_at);

CREATE TABLE IF NOT EXISTS owner_businesses (
  business_id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES owner_accounts(owner_id) ON DELETE CASCADE,
  modality TEXT NOT NULL DEFAULT 'intermediaria'
    CHECK (modality IN ('local', 'intermediaria', 'seresta')),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_owner_businesses_owner_id
  ON owner_businesses (owner_id);

CREATE TABLE IF NOT EXISTS owner_modality_enrollments (
  owner_id TEXT NOT NULL REFERENCES owner_accounts(owner_id) ON DELETE CASCADE,
  modality TEXT NOT NULL
    CHECK (modality IN ('local', 'intermediaria', 'seresta')),
  status TEXT NOT NULL
    CHECK (status IN ('exploring', 'onboarding', 'active', 'paused', 'waitlist')),
  plan_code TEXT NOT NULL DEFAULT 'starter',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, modality)
);
