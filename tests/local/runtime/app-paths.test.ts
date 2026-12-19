import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_PATHS, resolveAppPaths } from '../../../apps/local/src/runtime/app-paths.js';

describe('resolveAppPaths', () => {
  it('devuelve los valores por defecto actuales', () => {
    expect(resolveAppPaths()).toEqual(DEFAULT_APP_PATHS);
    expect(DEFAULT_APP_PATHS).toEqual({
      businessConfigPath: 'negocio.json',
      sqliteDatabasePath: 'data/appointments.sqlite',
      whatsappAuthDataPath: '.wwebjs_auth',
      googleAuthDir: '.google_auth',
      logsDir: 'logs',
    });
  });

  it('permite sobreescribir rutas manteniendo el resto', () => {
    expect(
      resolveAppPaths({
        businessConfigPath: 'C:/data/negocio.json',
        sqliteDatabasePath: 'C:/data/app.sqlite',
      }),
    ).toEqual({
      ...DEFAULT_APP_PATHS,
      businessConfigPath: 'C:/data/negocio.json',
      sqliteDatabasePath: 'C:/data/app.sqlite',
    });
  });
});
