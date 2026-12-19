import { copyFile, mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  ConfigurationError,
  parseBusinessConfig,
  type ExternalBusinessConfig,
} from '../../../../../packages/core/src/config/load-config.js';

export interface ConfigStatus {
  path: string;
  exists: boolean;
  valid: boolean;
  businessName?: string;
  error?: string;
}

export interface ConfigValidationResult {
  valid: boolean;
  error?: string;
  field?: string;
}

export interface ConfigLoadResult {
  exists: boolean;
  config?: ExternalBusinessConfig;
  error?: string;
}

function asExternalConfig(value: unknown): ExternalBusinessConfig | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  return value as ExternalBusinessConfig;
}

export async function getConfigStatus(filePath: string): Promise<ConfigStatus> {
  try {
    const content = await readFile(filePath, 'utf8');
    try {
      const parsed = JSON.parse(content) as unknown;
      const validated = parseBusinessConfig(parsed);
      return {
        path: filePath,
        exists: true,
        valid: true,
        businessName: validated.name,
      };
    } catch (error) {
      if (error instanceof ConfigurationError) {
        return {
          path: filePath,
          exists: true,
          valid: false,
          error: error.message,
        };
      }
      const message = error instanceof Error ? error.message : String(error);
      return {
        path: filePath,
        exists: true,
        valid: false,
        error: `Configuración inválida: ${message}`,
      };
    }
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: string }).code
        : undefined;
    if (code === 'ENOENT') {
      return { path: filePath, exists: false, valid: false };
    }
    const message = error instanceof Error ? error.message : String(error);
    return {
      path: filePath,
      exists: false,
      valid: false,
      error: `No se pudo leer la configuración: ${message}`,
    };
  }
}

export async function loadConfigDraft(filePath: string): Promise<ConfigLoadResult> {
  try {
    const content = await readFile(filePath, 'utf8');
    const parsed = JSON.parse(content) as unknown;
    return { exists: true, config: asExternalConfig(parsed) };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code?: string }).code
        : undefined;
    if (code === 'ENOENT') {
      return { exists: false };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { exists: false, error: `No se pudo leer el archivo: ${message}` };
  }
}

export function validateConfigDraft(input: unknown): ConfigValidationResult {
  try {
    parseBusinessConfig(input);
    return { valid: true };
  } catch (error) {
    if (error instanceof ConfigurationError) {
      return { valid: false, error: error.message, field: error.field };
    }
    const message = error instanceof Error ? error.message : String(error);
    return { valid: false, error: message };
  }
}

async function backupConfigBeforeSave(filePath: string): Promise<void> {
  try {
    await readFile(filePath, 'utf8');
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? (error as { code?: string }).code : undefined;
    if (code === 'ENOENT') return;
    throw error;
  }

  const backupDir = join(dirname(filePath), 'backups');
  await mkdir(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupName = `negocio-${stamp}.json`;
  await copyFile(filePath, join(backupDir, backupName));

  const entries = (await readdir(backupDir))
    .filter((file) => file.startsWith('negocio-') && file.endsWith('.json'))
    .sort();
  const excess = entries.length - 5;
  for (let i = 0; i < excess; i += 1) {
    await unlink(join(backupDir, entries[i])).catch(() => undefined);
  }
}

export async function saveConfigDraft(
  filePath: string,
  input: unknown,
): Promise<ConfigValidationResult> {
  const validation = validateConfigDraft(input);
  if (!validation.valid) return validation;

  await backupConfigBeforeSave(filePath);
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(input, null, 2)}\n`, 'utf8');
  return { valid: true };
}
