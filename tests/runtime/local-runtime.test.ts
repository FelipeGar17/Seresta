import { describe, expect, it, vi } from 'vitest';
import { createLocalRuntime } from '../../src/runtime/local-runtime.js';
import { openSqliteStorage } from '../../src/core/storage/sqlite-storage.js';
import type { WhatsAppConnector } from '../../src/connectors/whatsapp/whatsapp-connector.js';

const business = {
  businessId: 'biz',
  name: 'Negocio',
  timezone: 'America/Bogota',
  whatsappNumber: '573001112233',
  googleCalendarId: 'cal@example.com',
  services: [],
  businessHours: {},
  bookingPolicy: { appointmentIntervalMinutes: 30 },
} as any;

describe('createLocalRuntime', () => {
  it('arranca y se detiene con dobles sin servicios reales', async () => {
    const events: string[] = [];
    let onReadyCb: (() => Promise<void>) | undefined;
    let closed = false;

    const whatsapp: WhatsAppConnector = {
      async start(_onMessage, onReady) {
        onReadyCb = onReady;
        await onReady();
      },
      async sendMessage() {},
      async close() {
        closed = true;
      },
    };

    const runtime = createLocalRuntime({
      paths: {
        businessConfigPath: 'custom/negocio.json',
        sqliteDatabasePath: ':memory:',
        whatsappAuthDataPath: 'custom/.wwebjs_auth',
        googleAuthDir: 'custom/.google_auth',
      },
      deps: {
        loadBusiness: (path) => {
          expect(path).toBe('custom/negocio.json');
          return business;
        },
        createCalendar: async (paths) => {
          expect(paths.googleAuthDir).toBe('custom/.google_auth');
          return {
            async listBusyAppointments() {
              return [];
            },
            async createReservationEvent() {
              return 'evt';
            },
            async deleteReservationEvent() {},
          } as any;
        },
        openStorage: (path) => {
          expect(path).toBe(':memory:');
          return openSqliteStorage(':memory:');
        },
        createWhatsApp: (_handlers, paths) => {
          expect(paths.whatsappAuthDataPath).toBe('custom/.wwebjs_auth');
          return whatsapp;
        },
      },
      maintenanceIntervalMs: 60_000,
      onEvent: (event) => events.push(event.type),
    });

    await runtime.start();
    expect(onReadyCb).toBeTypeOf('function');
    expect(events).toEqual(['config-ok', 'calendar-ok', 'ready', 'started']);
    expect(runtime.getPaths().businessConfigPath).toBe('custom/negocio.json');

    await runtime.stop('test');
    expect(closed).toBe(true);
    expect(events).toContain('stopped');
  });
});
