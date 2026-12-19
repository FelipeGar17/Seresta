import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { migrateLegacyDesktopData, resolveDesktopAppPaths } from '../../../apps/local/src/desktop/main/desktop-paths.js';

function makeTemp(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

describe('desktop-paths', () => {
  it('usa userData por defecto y permite overrides por env', () => {
    const userDataDir = join('C:', 'Users', 'test', 'AppData', 'Roaming', 'Seresta');
    const resolved = resolveDesktopAppPaths({
      userDataDir,
      cwd: 'C:\\repo',
      env: {
        BUSINESS_CONFIG_PATH: 'D:\\custom\\negocio.json',
      } as NodeJS.ProcessEnv,
    });

    expect(resolved.paths.businessConfigPath).toBe('D:\\custom\\negocio.json');
    expect(resolved.paths.sqliteDatabasePath).toBe(join(userDataDir, 'data', 'appointments.sqlite'));
    expect(resolved.paths.googleAuthDir).toBe(join(userDataDir, 'google-auth'));
    expect(resolved.paths.whatsappAuthDataPath).toBe(join(userDataDir, 'whatsapp-auth'));
    expect(resolved.usesDefault.businessConfigPath).toBe(false);
    expect(resolved.usesDefault.sqliteDatabasePath).toBe(true);
  });

  it('migra datos legacy copiando sin sobrescribir destinos existentes', () => {
    const root = makeTemp('seresta-migrate-');
    const userDataDir = join(root, 'userData');
    const cwd = join(root, 'legacy');
    mkdirSync(join(cwd, 'data'), { recursive: true });
    mkdirSync(join(cwd, '.google_auth'), { recursive: true });
    mkdirSync(join(cwd, '.wwebjs_auth'), { recursive: true });
    writeFileSync(join(cwd, 'negocio.json'), '{"nombre":"Legacy"}\n', 'utf8');
    writeFileSync(join(cwd, 'data', 'appointments.sqlite'), 'db', 'utf8');
    writeFileSync(join(cwd, '.google_auth', 'tokens.json'), '{"a":1}', 'utf8');
    writeFileSync(join(cwd, '.wwebjs_auth', 'session.txt'), 'session', 'utf8');

    const resolution = resolveDesktopAppPaths({ userDataDir, cwd, env: {} as NodeJS.ProcessEnv });
    const report = migrateLegacyDesktopData(resolution);

    expect(report.items.find((i) => i.key === 'businessConfigPath')?.status).toBe('copied');
    expect(report.items.find((i) => i.key === 'sqliteDatabasePath')?.status).toBe('copied');
    expect(report.items.find((i) => i.key === 'googleAuthDir')?.status).toBe('copied');
    expect(report.items.find((i) => i.key === 'whatsappAuthDataPath')?.status).toBe('copied');
    expect(readFileSync(resolution.paths.businessConfigPath, 'utf8')).toContain('Legacy');
    expect(existsSync(join(resolution.paths.googleAuthDir, 'tokens.json'))).toBe(true);
    expect(existsSync(join(resolution.paths.whatsappAuthDataPath, 'session.txt'))).toBe(true);

    // No mueve el origen.
    expect(existsSync(join(cwd, 'negocio.json'))).toBe(true);

    // Segunda pasada no sobrescribe.
    writeFileSync(join(cwd, 'negocio.json'), '{"nombre":"Cambiado"}\n', 'utf8');
    const report2 = migrateLegacyDesktopData(resolution);
    expect(report2.items.find((i) => i.key === 'businessConfigPath')?.status).toBe('skipped-existing');
    expect(readFileSync(resolution.paths.businessConfigPath, 'utf8')).toContain('Legacy');

    rmSync(root, { recursive: true, force: true });
  });

  it('no migra rutas sobreescritas por env y no copia orígenes vacíos', () => {
    const root = makeTemp('seresta-migrate-skip-');
    const userDataDir = join(root, 'userData');
    const cwd = join(root, 'legacy');
    mkdirSync(join(cwd, '.google_auth'), { recursive: true }); // vacío
    mkdirSync(cwd, { recursive: true });

    const resolution = resolveDesktopAppPaths({
      userDataDir,
      cwd,
      env: { BUSINESS_CONFIG_PATH: join(root, 'custom.json') } as NodeJS.ProcessEnv,
    });
    const report = migrateLegacyDesktopData(resolution);

    expect(report.items.find((i) => i.key === 'businessConfigPath')?.status).toBe('skipped-overridden');
    expect(report.items.find((i) => i.key === 'googleAuthDir')?.status).toBe('skipped-missing-source');

    rmSync(root, { recursive: true, force: true });
  });
});
