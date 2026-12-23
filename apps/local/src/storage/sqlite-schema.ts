import type Database from 'better-sqlite3';

export type SqliteDatabase = InstanceType<typeof Database>;

/**
 * Versión del esquema SQLite local. Cada incremento debe añadir una migración
 * explícita e idempotente en `initializeSqliteSchema` y respaldar la BD antes
 * de abrirla (ver `sqlite-storage.ts`).
 *
 * v1: conversaciones, reservas, bandeja de WhatsApp.
 * v2: catálogo relacional de equipo (barberos, horarios, servicios permitidos,
 *     calendario asociado) y referencia de barbero/calendario en reservas.
 */
export const SQLITE_SCHEMA_VERSION = 2;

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

interface LegacyReservationRow {
  id: string;
  payload: string;
}

function backfillReservationReferences(database: SqliteDatabase): void {
  const rows = database
    .prepare('SELECT id, payload FROM reservations')
    .all() as LegacyReservationRow[];
  if (rows.length === 0) return;

  const update = database.prepare(
    `UPDATE reservations
     SET barber_id = ?, calendar_id = ?
     WHERE id = ?`,
  );

  for (const row of rows) {
    let barberId: string | null = null;
    let calendarId: string | null = null;
    try {
      const parsed: unknown = JSON.parse(row.payload);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        if (typeof record.barberId === 'string' && record.barberId.trim()) {
          barberId = record.barberId.trim();
        }
        if (typeof record.calendarId === 'string' && record.calendarId.trim()) {
          calendarId = record.calendarId.trim();
        }
      }
    } catch {
      // Un payload histórico ilegible no debe impedir la migración: se conserva
      // tal cual y las referencias quedan vacías (nunca se asignan por suposición).
    }
    update.run(barberId, calendarId, row.id);
  }
}

function applyStaffCatalogSchema(database: SqliteDatabase): void {
  database.exec(`
    ALTER TABLE reservations ADD COLUMN barber_id TEXT;
    ALTER TABLE reservations ADD COLUMN calendar_id TEXT;

    CREATE TABLE IF NOT EXISTS business_barbers (
      business_id TEXT NOT NULL,
      barber_id TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      calendar_id TEXT,
      archived_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (business_id, barber_id)
    );

    CREATE TABLE IF NOT EXISTS barber_schedules (
      business_id TEXT NOT NULL,
      barber_id TEXT NOT NULL,
      weekday TEXT NOT NULL CHECK (
        weekday IN ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')
      ),
      slot_index INTEGER NOT NULL CHECK (slot_index >= 0),
      opens_at TEXT NOT NULL,
      closes_at TEXT NOT NULL,
      PRIMARY KEY (business_id, barber_id, weekday, slot_index),
      FOREIGN KEY (business_id, barber_id)
        REFERENCES business_barbers (business_id, barber_id)
        ON DELETE CASCADE
        ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS barber_services (
      business_id TEXT NOT NULL,
      barber_id TEXT NOT NULL,
      service_id TEXT NOT NULL,
      PRIMARY KEY (business_id, barber_id, service_id),
      FOREIGN KEY (business_id, barber_id)
        REFERENCES business_barbers (business_id, barber_id)
        ON DELETE CASCADE
        ON UPDATE CASCADE
    );

    CREATE INDEX IF NOT EXISTS reservations_by_barber
      ON reservations (business_id, barber_id, starts_at);

    CREATE INDEX IF NOT EXISTS business_barbers_by_calendar
      ON business_barbers (business_id, calendar_id);

    -- La relación con reservas impide el borrado físico de un barbero
    -- referenciado. Si se quiere dar de baja, la capa de datos lo archiva
    -- (active = 0, archived_at) conservando el registro y sus reservas.
    CREATE TRIGGER IF NOT EXISTS prevent_barber_delete_with_reservations
    BEFORE DELETE ON business_barbers
    WHEN EXISTS (
      SELECT 1
      FROM reservations
      WHERE business_id = OLD.business_id
        AND barber_id = OLD.barber_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'No se puede eliminar un barbero con reservas referenciadas');
    END;
  `);

  backfillReservationReferences(database);
}

/**
 * Aplica migraciones versionadas. Cada conexión debe activar foreign_keys (se
 * hace aquí y también al abrir la BD). Los datos históricos se preservan y
 * las reservas nunca reciben un barbero por suposición.
 */
export function initializeSqliteSchema(database: SqliteDatabase): void {
  database.pragma('foreign_keys = ON');
  database.pragma('busy_timeout = 5000');

  const version = getUserVersion(database);
  if (version > SQLITE_SCHEMA_VERSION) {
    throw new Error(
      `La base de datos local (versión ${version}) es más nueva que esta versión de Seresta (soporta hasta ${SQLITE_SCHEMA_VERSION}). Actualiza Seresta antes de continuar.`,
    );
  }

  if (version === SQLITE_SCHEMA_VERSION) return;

  const migrate = database.transaction(() => {
    let current = getUserVersion(database);

    if (current === 0) {
      applyBaseSchema(database);
      current = 1;
      setUserVersion(database, current);
    }

    if (current === 1) {
      applyStaffCatalogSchema(database);
      current = 2;
      setUserVersion(database, current);
    }

    if (current !== SQLITE_SCHEMA_VERSION) {
      throw new Error(
        `No se pudo migrar la base de datos local de la versión ${version} a ${SQLITE_SCHEMA_VERSION}.`,
      );
    }
  });

  migrate();

  const violations = database.pragma('foreign_key_check') as unknown[];
  if (violations.length > 0) {
    throw new Error(
      `La base de datos local tiene ${violations.length} referencia(s) de clave foránea inválida(s).`,
    );
  }
}

/** Devuelve las violaciones de claves foráneas (vacío si la BD es íntegra). */
export function checkSqliteForeignKeys(database: SqliteDatabase): unknown[] {
  return database.pragma('foreign_key_check') as unknown[];
}
