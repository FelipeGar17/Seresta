import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { parseBusinessConfig } from '../../../../../packages/core/src/config/load-config.js';
import { SQLITE_SCHEMA_VERSION } from '../../storage/sqlite-storage.js';
import type { BackupFileSummary, BackupKind } from '../shared/ipc.js';

export const BACKUP_FORMAT = 'seresta-local-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const DEFAULT_BACKUPS_TO_KEEP = 5;
export const BACKUP_FILE_SUFFIX = '.seresta-backup.json';

export interface BackupDataPaths {
  configPath: string;
  databasePath: string;
}

export interface SerestaBackupBundle {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_FORMAT_VERSION;
  createdAt: string;
  schemaVersion: number | null;
  config: unknown;
  databaseBase64: string | null;
}

export interface RestoreBackupResult {
  restoredConfigPath: string;
  restoredDatabasePath: string | null;
  safetyBackupPath: string | null;
}

const timestampForFile = (now: Date): string =>
  now.toISOString().replace(/[:.]/g, '-');

async function snapshotDatabaseToFile(sourcePath: string, destinationPath: string): Promise<void> {
  const source = new Database(sourcePath);
  try {
    await source.backup(destinationPath);
  } finally {
    source.close();
  }
}

function inspectSqliteFile(path: string): { schemaVersion: number; integrityOk: boolean } {
  const database = new Database(path, { readonly: true });
  try {
    const integrity = database.pragma('integrity_check', { simple: true });
    const schemaVersion = database.pragma('user_version', { simple: true });
    if (typeof schemaVersion !== 'number') {
      throw new Error('No se pudo leer la versión del esquema SQLite.');
    }
    return { schemaVersion, integrityOk: integrity === 'ok' };
  } finally {
    database.close();
  }
}

async function buildDatabaseSnapshot(databasePath: string): Promise<{
  databaseBase64: string | null;
  schemaVersion: number | null;
}> {
  if (!existsSync(databasePath)) {
    return { databaseBase64: null, schemaVersion: null };
  }

  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'seresta-backup-snapshot-'));
  try {
    const snapshotPath = join(temporaryDirectory, 'snapshot.sqlite');
    await snapshotDatabaseToFile(databasePath, snapshotPath);
    const { schemaVersion, integrityOk } = inspectSqliteFile(snapshotPath);
    if (!integrityOk) {
      throw new Error('La base de datos local no pasó la verificación de integridad.');
    }
    if (schemaVersion > SQLITE_SCHEMA_VERSION) {
      throw new Error(
        `La base de datos local usa el esquema ${schemaVersion}, más nuevo que el soportado (${SQLITE_SCHEMA_VERSION}).`,
      );
    }
    const bytes = await readFile(snapshotPath);
    return { databaseBase64: bytes.toString('base64'), schemaVersion };
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

export async function buildDataBackupBundle(
  paths: BackupDataPaths,
  now: Date = new Date(),
): Promise<SerestaBackupBundle> {
  const configText = await readFile(paths.configPath, 'utf8');
  const config: unknown = JSON.parse(configText);
  parseBusinessConfig(config);
  const database = await buildDatabaseSnapshot(paths.databasePath);

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_FORMAT_VERSION,
    createdAt: now.toISOString(),
    schemaVersion: database.schemaVersion,
    config,
    databaseBase64: database.databaseBase64,
  };
}

async function writeFileAtomically(path: string, content: string | Buffer): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporaryPath = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temporaryPath, content);
  try {
    await rename(temporaryPath, path);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}

export async function exportDataBackup(options: {
  configPath: string;
  databasePath: string;
  outputPath: string;
  now?: Date;
}): Promise<SerestaBackupBundle> {
  const bundle = await buildDataBackupBundle(
    { configPath: options.configPath, databasePath: options.databasePath },
    options.now,
  );
  await writeFileAtomically(options.outputPath, JSON.stringify(bundle));
  return bundle;
}

/**
 * Respaldo previo a una actualización de la app. La Fase 6 (actualizador)
 * debe invocarlo antes de reemplazar binarios; conserva los últimos respaldos
 * y nunca modifica los datos actuales.
 */
export async function createPreUpdateBackup(options: {
  configPath: string;
  databasePath: string;
  backupDir: string;
  keep?: number;
  now?: Date;
}): Promise<string> {
  return createLocalBackup({
    ...options,
    prefix: 'pre-update',
  });
}

export async function createLocalBackup(options: {
  configPath: string;
  databasePath: string;
  backupDir: string;
  prefix?: string;
  keep?: number;
  now?: Date;
}): Promise<string> {
  const now = options.now ?? new Date();
  const prefix = options.prefix ?? 'manual';
  const keep = Math.max(1, options.keep ?? DEFAULT_BACKUPS_TO_KEEP);
  await mkdir(options.backupDir, { recursive: true });

  const outputPath = join(
    options.backupDir,
    `${prefix}-${timestampForFile(now)}${BACKUP_FILE_SUFFIX}`,
  );
  await exportDataBackup({
    configPath: options.configPath,
    databasePath: options.databasePath,
    outputPath,
    now,
  });

  const entries = (await readdir(options.backupDir))
    .filter((entry) => entry.startsWith(`${prefix}-`) && entry.endsWith(BACKUP_FILE_SUFFIX))
    .sort();
  const excess = entries.length - keep;
  for (let index = 0; index < excess; index += 1) {
    await unlink(join(options.backupDir, entries[index] ?? '')).catch(() => undefined);
  }
  return outputPath;
}

function backupKindFromName(name: string): BackupKind {
  if (name.startsWith('manual-')) return 'manual';
  if (name.startsWith('pre-update-')) return 'pre-update';
  if (name.startsWith('pre-restore-')) return 'pre-restore';
  return 'other';
}

function isBackupArtifact(name: string): boolean {
  if (name.endsWith(BACKUP_FILE_SUFFIX)) return true;
  return name.startsWith('pre-restore-') && name.endsWith('-database.sqlite');
}

/**
 * Lista las copias locales guardadas en la carpeta de respaldos (solo nombres
 * de archivo y metadatos, nunca rutas absolutas para la UI).
 */
export async function listLocalBackups(backupDir: string): Promise<BackupFileSummary[]> {
  let entries: string[];
  try {
    entries = await readdir(backupDir);
  } catch {
    return [];
  }
  const files: BackupFileSummary[] = [];
  for (const entry of entries) {
    if (!isBackupArtifact(entry)) continue;
    try {
      const info = await stat(join(backupDir, entry));
      if (!info.isFile()) continue;
      files.push({
        name: entry,
        kind: backupKindFromName(entry),
        sizeBytes: info.size,
        modifiedAt: info.mtime.toISOString(),
      });
    } catch {
      // Un archivo desaparecido durante la lectura no debe romper la lista.
    }
  }
  return files.sort((a, b) => {
    const byDate = b.modifiedAt.localeCompare(a.modifiedAt);
    return byDate !== 0 ? byDate : b.name.localeCompare(a.name);
  });
}

export function backupFileDisplayName(path: string): string {
  return basename(path);
}

export function validateBackupBundle(input: unknown): SerestaBackupBundle {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new Error('El archivo de copia no es un respaldo de Seresta válido.');
  }
  const record = input as Record<string, unknown>;
  if (record.format !== BACKUP_FORMAT) {
    throw new Error('El archivo no corresponde a una copia de seguridad de Seresta Local.');
  }
  if (record.version !== BACKUP_FORMAT_VERSION) {
    throw new Error(
      `La versión de la copia (${String(record.version)}) no es compatible con esta versión de Seresta.`,
    );
  }
  if (typeof record.createdAt !== 'string' || Number.isNaN(Date.parse(record.createdAt))) {
    throw new Error('La copia de seguridad no tiene una fecha válida.');
  }
  const schemaVersion = record.schemaVersion;
  if (
    schemaVersion !== null &&
    (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion) || schemaVersion < 0)
  ) {
    throw new Error('La copia de seguridad tiene una versión de esquema inválida.');
  }
  if (schemaVersion !== null && schemaVersion > SQLITE_SCHEMA_VERSION) {
    throw new Error(
      `La copia usa el esquema ${schemaVersion}, más nuevo que el soportado por esta app (${SQLITE_SCHEMA_VERSION}). Actualiza Seresta antes de restaurar.`,
    );
  }
  if (
    record.databaseBase64 !== null &&
    (typeof record.databaseBase64 !== 'string' || record.databaseBase64.trim() === '')
  ) {
    throw new Error('La copia de seguridad no contiene una base de datos válida.');
  }
  parseBusinessConfig(record.config);

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_FORMAT_VERSION,
    createdAt: record.createdAt,
    schemaVersion: schemaVersion as number | null,
    config: record.config,
    databaseBase64: record.databaseBase64 as string | null,
  };
}

async function validateDatabaseBase64(base64: string): Promise<Buffer> {
  let bytes: Buffer;
  try {
    bytes = Buffer.from(base64, 'base64');
  } catch {
    throw new Error('No se pudo decodificar la base de datos de la copia.');
  }
  if (bytes.length === 0) {
    throw new Error('La base de datos de la copia está vacía.');
  }

  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'seresta-backup-verify-'));
  try {
    const probePath = join(temporaryDirectory, 'probe.sqlite');
    await writeFile(probePath, bytes);
    try {
      const { schemaVersion, integrityOk } = inspectSqliteFile(probePath);
      if (!integrityOk) {
        throw new Error('La base de datos de la copia no pasó la verificación de integridad.');
      }
      if (schemaVersion > SQLITE_SCHEMA_VERSION) {
        throw new Error(
          `La base de datos de la copia usa el esquema ${schemaVersion}, más nuevo que el soportado (${SQLITE_SCHEMA_VERSION}).`,
        );
      }
    } catch (error) {
      if (error instanceof Error && /integridad|esquema/.test(error.message)) throw error;
      throw new Error('La base de datos de la copia no es un archivo SQLite válido.');
    }
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
  return bytes;
}

export async function readBackupBundle(bundlePath: string): Promise<SerestaBackupBundle> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(bundlePath, 'utf8'));
  } catch {
    throw new Error('No se pudo leer el archivo de copia de seguridad o no es un JSON válido.');
  }
  return validateBackupBundle(parsed);
}

export async function restoreDataBackup(options: {
  bundlePath: string;
  configPath: string;
  databasePath: string;
  backupDir: string;
  createSafetyBackup?: boolean;
  now?: Date;
}): Promise<RestoreBackupResult> {
  const bundle = await readBackupBundle(options.bundlePath);
  const databaseBytes =
    bundle.databaseBase64 === null ? null : await validateDatabaseBase64(bundle.databaseBase64);

  let safetyBackupPath: string | null = null;
  if (options.createSafetyBackup !== false) {
    if (existsSync(options.configPath)) {
      safetyBackupPath = await createLocalBackup({
        configPath: options.configPath,
        databasePath: options.databasePath,
        backupDir: options.backupDir,
        prefix: 'pre-restore',
        now: options.now,
      });
    } else if (existsSync(options.databasePath)) {
      // Caso parcial: falta la configuración pero hay una BD que no se debe
      // perder al restaurar.
      await mkdir(options.backupDir, { recursive: true });
      const stamp = timestampForFile(options.now ?? new Date());
      const safetyDatabasePath = join(
        options.backupDir,
        `pre-restore-${stamp}-database.sqlite`,
      );
      await snapshotDatabaseToFile(options.databasePath, safetyDatabasePath);
      safetyBackupPath = safetyDatabasePath;
    }
  }

  await writeFileAtomically(
    options.configPath,
    `${JSON.stringify(bundle.config, null, 2)}\n`,
  );

  if (databaseBytes) {
    await mkdir(dirname(options.databasePath), { recursive: true });
    // Un WAL/SHM viejo podría aplicarse sobre la base restaurada.
    await unlink(`${options.databasePath}-wal`).catch(() => undefined);
    await unlink(`${options.databasePath}-shm`).catch(() => undefined);
    await writeFileAtomically(options.databasePath, databaseBytes);
  }

  return {
    restoredConfigPath: options.configPath,
    restoredDatabasePath: databaseBytes ? options.databasePath : null,
    safetyBackupPath,
  };
}
