import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { SqliteConversationStore } from './sqlite-conversation-store.js';
import { SqliteReservationRepository } from './sqlite-reservation-repository.js';
import { SqliteIncomingMessageStore } from './sqlite-incoming-message-store.js';
import { SqliteBusinessCatalog } from './sqlite-business-catalog.js';
import type { IncomingMessageStore } from '../../../../packages/core/src/messaging/incoming-message-store.js';
import {
  SQLITE_SCHEMA_VERSION,
  initializeSqliteSchema,
  type SqliteDatabase,
} from './sqlite-schema.js';

export const DEFAULT_SQLITE_PATH = 'data/appointments.sqlite';
export { SQLITE_SCHEMA_VERSION };

export interface SqliteStorage {
  database: SqliteDatabase;
  conversations: SqliteConversationStore;
  reservations: SqliteReservationRepository;
  incomingMessages: IncomingMessageStore;
  businessCatalog: SqliteBusinessCatalog;
  close(): void;
}

function backupDatabaseBeforeMigration(databasePath: string): void {
  if (databasePath === ':memory:' || !existsSync(databasePath)) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = resolve(`${databasePath}.before-migration-${stamp}.bak`);
  copyFileSync(databasePath, backupPath);
  // WAL/SHM pueden existir; copiar si están presentes para un respaldo consistente.
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${databasePath}${suffix}`;
    if (existsSync(sidecar)) {
      copyFileSync(sidecar, `${backupPath}${suffix}`);
    }
  }
}

function readUserVersion(databasePath: string): number {
  const database = new Database(databasePath, { readonly: true });
  try {
    const row = database.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined;
    return typeof row?.user_version === 'number' ? row.user_version : 0;
  } finally {
    database.close();
  }
}

export function openSqliteStorage(
  databasePath: string = DEFAULT_SQLITE_PATH,
): SqliteStorage {
  if (!databasePath.trim()) {
    throw new Error('SQLite database path cannot be empty');
  }

  if (databasePath !== ':memory:') {
    mkdirSync(dirname(resolve(databasePath)), { recursive: true });
  }

  // Respaldo solo cuando una BD existente necesita migración.
  if (databasePath !== ':memory:' && existsSync(databasePath)) {
    try {
      const version = readUserVersion(databasePath);
      if (version < SQLITE_SCHEMA_VERSION) {
        backupDatabaseBeforeMigration(databasePath);
      }
    } catch {
      // Si no se puede leer la versión, no bloquear la apertura; el esquema reportará el error real.
    }
  }

  const database = new Database(databasePath);
  try {
    database.pragma('journal_mode = WAL');
    database.pragma('busy_timeout = 5000');
    database.pragma('foreign_keys = ON');
    initializeSqliteSchema(database);

    return {
      database,
      conversations: new SqliteConversationStore(database),
      reservations: new SqliteReservationRepository(database),
      incomingMessages: new SqliteIncomingMessageStore(database),
      businessCatalog: new SqliteBusinessCatalog(database),
      close: () => database.close(),
    };
  } catch (error) {
    database.close();
    throw error;
  }
}
