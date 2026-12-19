import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseBusinessConfig } from '../../packages/core/src/config/load-config.js';
import { createWorkerCalendarConnector } from '../../apps/intermediario/src/google-calendar-worker.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Google Calendar Worker adapter', () => {
  it('reports the OAuth error code without logging the provider description', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>(
      async () =>
        Response.json(
          {
            error: 'invalid_client',
            error_description: 'sensitive provider detail',
          },
          { status: 401 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const business = parseBusinessConfig({
      businessId: 'test-business',
      nombre: 'Negocio de prueba',
      zonaHoraria: 'America/Bogota',
      whatsappNumero: '+573000000000',
      calendarId: 'test-calendar',
      servicios: [
        {
          id: 'test-service',
          nombre: 'Servicio de prueba',
          precio: 0,
          duracionMinutos: 30,
          activo: true,
        },
      ],
      horariosAtencion: {
        monday: [{ abreA: '09:00', cierraA: '12:00' }],
      },
    });
    const calendar = createWorkerCalendarConnector({
      clientId: 'test-client-id',
      clientSecret: 'test-client-secret',
      refreshToken: 'test-refresh-token',
    });

    await expect(
      calendar.listBusyAppointments(
        business,
        new Date('2026-12-14T00:00:00.000Z'),
        new Date('2026-12-15T00:00:00.000Z'),
      ),
    ).rejects.toMatchObject({
      message: 'Google OAuth token refresh failed with HTTP 401 (invalid_client)',
    });
  });
});
