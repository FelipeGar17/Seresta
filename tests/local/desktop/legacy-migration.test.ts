import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { resolveDesktopAppPaths } from '../../../apps/local/src/desktop/main/desktop-paths.js';
import {
  applyLegacyMigration,
  dismissLegacyMigration,
  getMigrationOffer,
} from '../../../apps/local/src/desktop/main/legacy-migration.js';

function makeTemp(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function makeResolution(root: string) {
  const userDataDir = join(root, 'userData');
  const cwd = join(root, 'legacy');
  mkdirSync(join(cwd, 'data'), { recursive: true });
  mkdirSync(join(cwd, '.google_auth'), { recursive: true });
  mkdirSync(join(cwd, '.wwebjs_auth'), { recursive: true });
  writeFileSync(join(cwd, 'negocio.json'), '{"nombre":"Legacy"}\n', 'utf8');
  writeFileSync(join(cwd, 'data', 'appointments.sqlite'), 'db', 'utf8');
  writeFileSync(join(cwd, '.google_auth', 'tokens.json'), '{"a":1}', 'utf8');
  writeFileSync(join(cwd, '.wwebjs_auth', 'session.txt'), 'session', 'utf8');
  return resolveDesktopAppPaths({ userDataDir, cwd, env: {} as NodeJS.ProcessEnv });
}

describe('legacy-migration (oferta explícita)', () => {
  it('detecta oferta pendiente y copia solo al aplicar', () => {
    const root = makeTemp('seresta-legacy-offer-');
    const resolution = makeResolution(root);

    const pending = getMigrationOffer(resolution);
    expect(pending.status).toBe('pending');
    expect(pending.items.map((item) => item.key).sort()).toEqual([
      'businessConfigPath',
      'googleAuthDir',
      'sqliteDatabasePath',
      'whatsappAuthDataPath',
    ]);
    // Detectar no copia nada.
    expect(existsSync(resolution.paths.businessConfigPath)).toBe(false);

    const result = applyLegacyMigration(resolution);
    expect(result.ok).toBe(true);
    expect(result.items.length).toBeGreaterThan(0);
    expect(readFileSync(resolution.paths.businessConfigPath, 'utf8')).toContain('Legacy');
    expect(existsSync(join(resolution.paths.whatsappAuthDataPath, 'session.txt'))).toBe(true);

    const after = getMigrationOffer(resolution);
    expect(after.status).toBe('completed');
    expect(after.items).toEqual([]);

    rmSync(root, { recursive: true, force: true });
  });

  it('respeta la decisión de omitir y no vuelve a ofrecer', () => {
    const root = makeTemp('seresta-legacy-dismiss-');
    const resolution = makeResolution(root);

    const dismissed = dismissLegacyMigration(resolution);
    expect(dismissed.status).toBe('dismissed');
    expect(dismissed.items).toEqual([]);
    expect(existsSync(resolution.paths.businessConfigPath)).toBe(false);

    const next = getMigrationOffer(resolution);
    expect(next.status).toBe('dismissed');
    expect(next.items).toEqual([]);

    rmSync(root, { recursive: true, force: true });
  });

  it('reporta no pendiente cuando no hay datos legacy', () => {
    const root = makeTemp('seresta-legacy-none-');
    const userDataDir = join(root, 'userData');
    const cwd = join(root, 'legacy');
    mkdirSync(cwd, { recursive: true });
    const resolution = resolveDesktopAppPaths({ userDataDir, cwd, env: {} as NodeJS.ProcessEnv });

    const offer = getMigrationOffer(resolution);
    expect(offer.status).toBe('none');
    expect(offer.items).toEqual([]);

    const result = applyLegacyMigration(resolution);
    expect(result.ok).toBe(true);
    expect(result.items).toEqual([]);

    rmSync(root, { recursive: true, force: true });
  });
});
