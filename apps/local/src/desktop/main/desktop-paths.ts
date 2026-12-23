import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { resolveAppPaths, type AppPaths } from '../../runtime/app-paths.js';
import type { MigrationItemKey, MigrationItemSummary } from '../shared/ipc.js';

export interface DesktopPathResolution {
  /** Rutas efectivas que usa la app. */
  paths: AppPaths;
  /** Dónde se guardan datos de usuario (base). */
  userDataDir: string;
  /** Rutas legacy (cwd) consideradas para migración. */
  legacyPaths: AppPaths;
  /** Indica si cada ruta efectiva usa la ubicación por defecto de userData. */
  usesDefault: {
    businessConfigPath: boolean;
    sqliteDatabasePath: boolean;
    whatsappAuthDataPath: boolean;
    googleAuthDir: boolean;
    logsDir: boolean;
  };
}

export interface DesktopPathsInput {
  userDataDir: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

export interface MigrationItemResult {
  key: keyof AppPaths;
  status: 'copied' | 'skipped-existing' | 'skipped-missing-source' | 'skipped-overridden' | 'error';
  source: string;
  target: string;
  detail?: string;
}

export interface MigrationReport {
  migratedAt: string;
  items: MigrationItemResult[];
}

function hasEnvValue(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function dirHasEntries(path: string): boolean {
  try {
    return readdirSync(path).length > 0;
  } catch {
    return false;
  }
}

function pathExistsNonEmpty(path: string): boolean {
  if (!existsSync(path)) return false;
  try {
    const stat = statSync(path);
    if (stat.isDirectory()) return dirHasEntries(path);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

function isDirectory(path: string): boolean {
  try {
    return existsSync(path) && statSync(path).isDirectory();
  } catch {
    return false;
  }
}

export function resolveDesktopAppPaths(input: DesktopPathsInput): DesktopPathResolution {
  const env = input.env ?? process.env;
  const cwd = input.cwd ?? process.cwd();
  const userDataDir = resolve(input.userDataDir);
  const legacyPaths = resolveAppPaths();

  const defaults: AppPaths = {
    businessConfigPath: join(userDataDir, 'config', 'negocio.json'),
    sqliteDatabasePath: join(userDataDir, 'data', 'appointments.sqlite'),
    whatsappAuthDataPath: join(userDataDir, 'whatsapp-auth'),
    googleAuthDir: join(userDataDir, 'google-auth'),
    logsDir: join(userDataDir, 'logs'),
  };

  const businessOverride = hasEnvValue(env.BUSINESS_CONFIG_PATH) ? env.BUSINESS_CONFIG_PATH.trim() : undefined;
  const sqliteOverride = hasEnvValue(env.SQLITE_DATABASE_PATH) ? env.SQLITE_DATABASE_PATH.trim() : undefined;
  const googleOverride = hasEnvValue(env.GOOGLE_AUTH_DIR) ? env.GOOGLE_AUTH_DIR.trim() : undefined;
  const whatsappOverride = hasEnvValue(env.WHATSAPP_AUTH_DIR) ? env.WHATSAPP_AUTH_DIR.trim() : undefined;

  const paths: AppPaths = {
    businessConfigPath: businessOverride ?? defaults.businessConfigPath,
    sqliteDatabasePath: sqliteOverride ?? defaults.sqliteDatabasePath,
    whatsappAuthDataPath: whatsappOverride ?? defaults.whatsappAuthDataPath,
    googleAuthDir: googleOverride ?? defaults.googleAuthDir,
    logsDir: defaults.logsDir,
  };

  return {
    paths,
    userDataDir,
    legacyPaths: {
      businessConfigPath: resolve(cwd, legacyPaths.businessConfigPath),
      sqliteDatabasePath: resolve(cwd, legacyPaths.sqliteDatabasePath),
      whatsappAuthDataPath: resolve(cwd, legacyPaths.whatsappAuthDataPath),
      googleAuthDir: resolve(cwd, legacyPaths.googleAuthDir),
      logsDir: resolve(cwd, legacyPaths.logsDir),
    },
    usesDefault: {
      businessConfigPath: !businessOverride,
      sqliteDatabasePath: !sqliteOverride,
      whatsappAuthDataPath: !whatsappOverride,
      googleAuthDir: !googleOverride,
      logsDir: true,
    },
  };
}

const MIGRATION_KEYS: ReadonlyArray<MigrationItemKey> = [
  'businessConfigPath',
  'sqliteDatabasePath',
  'whatsappAuthDataPath',
  'googleAuthDir',
];

function measurePath(path: string): { fileCount: number; sizeBytes: number } {
  try {
    const stat = statSync(path);
    if (!stat.isDirectory()) {
      return { fileCount: 1, sizeBytes: stat.size };
    }
    let fileCount = 0;
    let sizeBytes = 0;
    for (const entry of readdirSync(path)) {
      const nested = measurePath(join(path, entry));
      fileCount += nested.fileCount;
      sizeBytes += nested.sizeBytes;
    }
    return { fileCount, sizeBytes };
  } catch {
    return { fileCount: 0, sizeBytes: 0 };
  }
}

/**
 * Enumera lo que se copiaría desde una instalación legacy sin modificar nada.
 * No expone rutas absolutas: solo categorías y tamaños para el resumen de UI.
 */
export function planLegacyDesktopMigration(
  resolution: DesktopPathResolution,
): MigrationItemSummary[] {
  const items: MigrationItemSummary[] = [];
  for (const key of MIGRATION_KEYS) {
    if (!resolution.usesDefault[key]) continue;
    const source = resolution.legacyPaths[key];
    const target = resolution.paths[key];
    if (pathExistsNonEmpty(target)) continue;
    if (!pathExistsNonEmpty(source)) continue;
    const kind: MigrationItemSummary['kind'] =
      key === 'whatsappAuthDataPath' || key === 'googleAuthDir' ? 'directory' : 'file';
    const measured = measurePath(source);
    items.push({ key, kind, ...measured });
  }
  return items;
}

function copyPath(source: string, target: string): void {
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true, errorOnExist: false, force: false });
}

function copySqliteSidecars(source: string, target: string): void {
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${source}${suffix}`;
    if (!existsSync(sidecar)) continue;
    copyPath(sidecar, `${target}${suffix}`);
  }
}

/**
 * Copia datos legacy del cwd a userData solo cuando el destino no tiene datos.
 * Nunca mueve ni sobrescribe. Pensado para instalación previa de Seresta Local.
 */
export function migrateLegacyDesktopData(resolution: DesktopPathResolution): MigrationReport {
  const items: MigrationItemResult[] = [];

  for (const key of MIGRATION_KEYS) {
    const source = resolution.legacyPaths[key];
    const target = resolution.paths[key];
    const useDefault = resolution.usesDefault[key];

    if (!useDefault) {
      items.push({ key, status: 'skipped-overridden', source, target, detail: 'Ruta definida por variable de entorno.' });
      continue;
    }

    if (pathExistsNonEmpty(target)) {
      items.push({ key, status: 'skipped-existing', source, target, detail: 'El destino ya tiene datos.' });
      continue;
    }

    if (!existsSync(source)) {
      items.push({ key, status: 'skipped-missing-source', source, target, detail: 'No hay datos legacy.' });
      continue;
    }

    // No copiar directorios vacíos ni archivos vacíos.
    if (!pathExistsNonEmpty(source)) {
      items.push({ key, status: 'skipped-missing-source', source, target, detail: 'El origen existe pero está vacío.' });
      continue;
    }

    try {
      // Si source es directorio, copiamos su contenido al target (target = dir).
      // Si source es archivo, copiamos archivo.
      if (isDirectory(source)) {
        mkdirSync(target, { recursive: true });
        cpSync(source, target, { recursive: true, errorOnExist: false, force: false });
      } else {
        copyPath(source, target);
        if (key === 'sqliteDatabasePath') {
          copySqliteSidecars(source, target);
        }
      }
      items.push({ key, status: 'copied', source, target });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      items.push({ key, status: 'error', source, target, detail });
    }
  }

  return { migratedAt: new Date().toISOString(), items };
}

export function formatMigrationReport(report: MigrationReport): string {
  const copied = report.items.filter((item) => item.status === 'copied');
  if (copied.length === 0) return 'No se migraron datos legacy.';
  return `Datos migrados a userData: ${copied.map((item) => `${item.key}`).join(', ')}.`;
}
