import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { resolveAppPaths, type AppPaths } from '../../runtime/app-paths.js';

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

function copyPath(source: string, target: string): void {
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, { recursive: true, errorOnExist: false, force: false });
}

/**
 * Copia datos legacy del cwd a userData solo cuando el destino no tiene datos.
 * Nunca mueve ni sobrescribe. Pensado para instalación previa de Seresta Local.
 */
export function migrateLegacyDesktopData(resolution: DesktopPathResolution): MigrationReport {
  const items: MigrationItemResult[] = [];
  const keys: Array<keyof AppPaths> = [
    'businessConfigPath',
    'sqliteDatabasePath',
    'whatsappAuthDataPath',
    'googleAuthDir',
  ];

  for (const key of keys) {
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
