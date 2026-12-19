import type Database from 'better-sqlite3';

export type SqliteDatabase = InstanceType<typeof Database>;

const SCHEMA_VERSION = 1;

function getUserVersion(database: SqliteDatabase): number {
  const row = database.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined;
  return typeof row?.user_version === 'number' ? row.user_version : 0;
}

function setUserVersion(database: SqliteDatabase, version: number): void {
  database.exec(`PRAGMA user_version = ${version}`);
}

function applyBaseSchema(database: SqliteDatabase): void {
  database.exec(`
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
      cancelled_at TEXT,
      payload TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS reservations_by_contact
      ON reservations (business_id, contact_id, status, starts_at);

    CREATE INDEX IF NOT EXISTS cancelled_reservations_by_date
      ON reservations (status, cancelled_at);

    CREATE TABLE IF NOT EXISTS whatsapp_inbox (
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

    CREATE INDEX IF NOT EXISTS whatsapp_inbox_by_contact
      ON whatsapp_inbox (contact_id, sequence, status);
  `);
}

/**
 * Aplica migraciones versionadas. Cada conexión debe activar foreign_keys (se
 * hace aquí y también al abrir la BD). Los datos históricos se preservan.
 */
export function initializeSqliteSchema(database: SqliteDatabase): void {
  database.pragma('foreign_keys = ON');
  database.pragma('busy_timeout = 5000');

  const version = getUserVersion(database);
  if (version > SCHEMA_VERSION) {
    throw new Error(
      `La base de datos local (versión ${version}) es más nueva que esta versión de Seresta (soporta hasta ${SCHEMA_VERSION}). Actualiza Seresta antes de continuar.`,
    );
  }

  if (version === SCHEMA_VERSION) return;

  const migrate = database.transaction(() => {
    let current = getUserVersion(database);

    if (current === 0) {
      applyBaseSchema(database);
      current = 1;
      setUserVersion(database, current);
    }

    // Futuras migraciones: if (current === 1) { ... current = 2; setUserVersion(...) }

    if (current !== SCHEMA_VERSION) {
      throw new Error(
        `No se pudo migrar la base de datos local de la versión ${version} a ${SCHEMA_VERSION}.`,
      );
    }
  });

  migrate();
}
