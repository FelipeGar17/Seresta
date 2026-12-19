import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DesktopRuntimeService } from '../../../apps/local/src/desktop/main/desktop-runtime-service.js';

describe('DesktopRuntimeService', () => {
  const prevSimulate = process.env.SERESTA_DESKTOP_SIMULATE;
  const tempDirs: string[] = [];

  afterEach(() => {
    if (prevSimulate === undefined) {
      delete process.env.SERESTA_DESKTOP_SIMULATE;
    } else {
      process.env.SERESTA_DESKTOP_SIMULATE = prevSimulate;
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('impide iniciar incluso en modo simulado si un barbero activo no tiene calendario vinculado', async () => {
    process.env.SERESTA_DESKTOP_SIMULATE = '1';
    const dir = mkdtempSync(join(tmpdir(), 'seresta-desktop-test-'));
    tempDirs.push(dir);
    const configPath = join(dir, 'negocio.json');

    writeFileSync(
      configPath,
      JSON.stringify({
        businessId: 'barberia-test',
        nombre: 'Barbería Test',
        zonaHoraria: 'America/Bogota',
        whatsappNumero: '+573001112233',
        calendarId: '',
        servicios: [
          {
            id: 'corte',
            nombre: 'Corte',
            precio: 25000,
            duracionMinutos: 30,
            activo: true,
          },
        ],
        horariosAtencion: {
          monday: [{ abreA: '09:00', cierraA: '18:00' }],
        },
        barberos: [
          {
            id: 'carlos',
            nombre: 'Carlos',
            activo: true,
          },
        ],
      }),
      'utf8',
    );

    const service = new DesktopRuntimeService({
      getPaths: () => ({
        businessConfigPath: configPath,
        sqliteDatabasePath: join(dir, 'test.sqlite'),
      }),
    });

    await expect(service.start()).rejects.toThrow(/sin calendario vinculado/i);

    const status = service.getStatus();
    expect(status.state).toBe('error');
    expect(status.missingCalendars).toEqual([
      expect.objectContaining({
        barberId: 'carlos',
        barberName: 'Carlos',
      }),
    ]);
    expect(status.components.calendar.state).toBe('action-required');
    expect(status.components.calendar.action).toBe('open-barbers');
    expect(status.components.calendar.actionLabel).toBe('Revisar calendarios');
  });
});
