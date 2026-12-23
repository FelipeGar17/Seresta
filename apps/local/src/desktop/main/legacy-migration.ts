import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { MigrationApplyResult, MigrationOffer } from '../shared/ipc.js';
import {
  migrateLegacyDesktopData,
  planLegacyDesktopMigration,
  type DesktopPathResolution,
} from './desktop-paths.js';

type StoredMigrationStatus = 'dismissed' | 'completed';

interface StoredMigrationState {
  status: StoredMigrationStatus;
  updatedAt: string;
}

const STATE_FILE_NAME = 'desktop-migration-state.json';

export function getMigrationStatePath(resolution: DesktopPathResolution): string {
  return join(resolution.userDataDir, STATE_FILE_NAME);
}

function readStoredState(resolution: DesktopPathResolution): StoredMigrationState | null {
  const statePath = getMigrationStatePath(resolution);
  if (!existsSync(statePath)) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(statePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (record.status !== 'dismissed' && record.status !== 'completed') return null;
    if (typeof record.updatedAt !== 'string' || Number.isNaN(Date.parse(record.updatedAt))) {
      return null;
    }
    return { status: record.status, updatedAt: record.updatedAt };
  } catch {
    return null;
  }
}

function writeStoredState(resolution: DesktopPathResolution, state: StoredMigrationState): void {
  const statePath = getMigrationStatePath(resolution);
  mkdirSync(dirname(statePath), { recursive: true });
  const temporaryPath = `${statePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(temporaryPath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  try {
    renameSync(temporaryPath, statePath);
  } catch (error) {
    try {
      unlinkSync(temporaryPath);
    } catch {
      // Limpieza de mejor esfuerzo.
    }
    throw error;
  }
}

/**
 * Indica si la app debe ofrecer copiar datos de una instalación anterior.
 * Una negativa explícita del usuario se respeta y no se vuelve a preguntar.
 */
export function getMigrationOffer(resolution: DesktopPathResolution): MigrationOffer {
  const stored = readStoredState(resolution);
  if (stored?.status === 'dismissed') {
    return { status: 'dismissed', items: [], updatedAt: stored.updatedAt };
  }

  const items = planLegacyDesktopMigration(resolution);
  if (items.length > 0) {
    return { status: 'pending', items };
  }
  if (stored?.status === 'completed') {
    return { status: 'completed', items: [], updatedAt: stored.updatedAt };
  }
  return { status: 'none', items: [] };
}

/**
 * Copia los datos legacy pendientes (solo si el usuario acepta) y registra la
 * finalización. Si falla algún elemento no se marca completado para permitir
 * reintentar.
 */
export function applyLegacyMigration(resolution: DesktopPathResolution): MigrationApplyResult {
  const pending = planLegacyDesktopMigration(resolution);
  if (pending.length === 0) {
    return { ok: true, items: [] };
  }

  const report = migrateLegacyDesktopData(resolution);
  const errors = report.items.filter((item) => item.status === 'error');
  const copiedKeys = new Set(
    report.items.filter((item) => item.status === 'copied').map((item) => item.key),
  );
  const copiedItems = pending.filter((item) => copiedKeys.has(item.key));

  if (errors.length > 0) {
    const detail = errors
      .map((item) => `${item.key}: ${item.detail ?? 'error desconocido'}`)
      .join(' · ');
    return {
      ok: false,
      items: copiedItems,
      error: `No se pudieron copiar todos los datos (${detail}).`,
    };
  }

  const updatedAt = new Date().toISOString();
  writeStoredState(resolution, { status: 'completed', updatedAt });
  return { ok: true, items: copiedItems, updatedAt };
}

/** El usuario eligió no importar la instalación anterior. No copia nada. */
export function dismissLegacyMigration(resolution: DesktopPathResolution): MigrationOffer {
  const updatedAt = new Date().toISOString();
  writeStoredState(resolution, { status: 'dismissed', updatedAt });
  return { status: 'dismissed', items: [], updatedAt };
}
