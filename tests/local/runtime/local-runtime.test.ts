import { describe, expect, it, vi } from 'vitest';
import { createLocalRuntime } from '../../../apps/local/src/runtime/local-runtime.js';
import { CalendarAccessError } from '../../../apps/local/src/connectors/google-calendar/google-calendar-connector.js';
import { openSqliteStorage } from '../../../apps/local/src/storage/sqlite-storage.js';
import type { WhatsAppConnector } from '../../../packages/core/src/messaging/whatsapp-connector.js';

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

  it('avisa cuando el calendario de un barbero no existe y no lo recrea solo', async () => {
    const events: string[] = [];
    const withBarber = {
      ...business,
      barbers: [
        { id: 'ana', name: 'Ana', active: true, googleCalendarId: 'cal-ana@example.com' },
      ],
    };
    const createSecondaryCalendar = vi.fn(async () => ({ id: 'cal-recreada' }));
    const runtime = createLocalRuntime({
      paths: {
        businessConfigPath: 'custom/negocio.json',
        sqliteDatabasePath: ':memory:',
      },
      deps: {
        loadBusiness: () => withBarber,
        createCalendar: async () =>
          ({
            async listBusyAppointments() {
              throw new CalendarAccessError(
                'No se encontró el calendario configurado',
                'cal-ana@example.com',
                404,
                'notFound',
              );
            },
            async createReservationEvent() {
              return 'evt';
            },
            async deleteReservationEvent() {},
            createSecondaryCalendar,
          }) as any,
        openStorage: () => openSqliteStorage(':memory:'),
        createWhatsApp: () => {
          throw new Error('WhatsApp no debe iniciarse con un calendario faltante.');
        },
      },
      maintenanceIntervalMs: 60_000,
      onEvent: (event) => events.push(event.type),
    });

    await expect(runtime.start()).rejects.toThrow(/Ana/);
    expect(events).toContain('calendar-missing');
    expect(events).not.toContain('calendar-ok');
    expect(createSecondaryCalendar).not.toHaveBeenCalled();
  });

  it('no inicia si el calendario del barbero ya no está en la lista de Google', async () => {
    const events: string[] = [];
    const withBarber = {
      ...business,
      barbers: [
        { id: 'ana', name: 'Ana', active: true, googleCalendarId: 'cal-ana@example.com' },
      ],
    };
    const runtime = createLocalRuntime({
      paths: {
        businessConfigPath: 'custom/negocio.json',
        sqliteDatabasePath: ':memory:',
      },
      deps: {
        loadBusiness: () => withBarber,
        createCalendar: async () =>
          ({
            // La API de eventos aún responde: el calendario está en papelera.
            async listBusyAppointments() {
              return [];
            },
            async createReservationEvent() {
              return 'evt';
            },
            async deleteReservationEvent() {},
            async getCalendarMetadata() {
              return { id: 'cal-ana@example.com' };
            },
            async listCalendars() {
              return [];
            },
          }) as any,
        openStorage: () => openSqliteStorage(':memory:'),
        createWhatsApp: () => {
          throw new Error('WhatsApp no debe iniciarse con un calendario eliminado.');
        },
      },
      maintenanceIntervalMs: 60_000,
      onEvent: (event) => events.push(event.type),
    });

    await expect(runtime.start()).rejects.toThrow(/Ana/);
    expect(events).toContain('calendar-missing');
    expect(events).not.toContain('calendar-ok');
  });

  it('no inicia si un barbero activo no tiene calendario vinculado', async () => {
    const events: string[] = [];
    const withUnlinked = {
      ...business,
      barbers: [{ id: 'ana', name: 'Ana', active: true }],
    };
    const runtime = createLocalRuntime({
      paths: {
        businessConfigPath: 'custom/negocio.json',
        sqliteDatabasePath: ':memory:',
      },
      deps: {
        loadBusiness: () => withUnlinked,
        createCalendar: async () =>
          ({
            async listBusyAppointments() {
              return [];
            },
            async createReservationEvent() {
              return 'evt';
            },
            async deleteReservationEvent() {},
          }) as any,
        openStorage: () => openSqliteStorage(':memory:'),
        createWhatsApp: () => {
          throw new Error('WhatsApp no debe iniciarse sin calendario de barbero.');
        },
      },
      maintenanceIntervalMs: 60_000,
      onEvent: (event) => events.push(event.type),
    });

    await expect(runtime.start()).rejects.toThrow(/sin calendario/i);
    expect(events).toContain('calendar-missing');
    expect(events).not.toContain('calendar-ok');
  });

  it('no inicia si el calendario único o del barbero quedó en estado pending-calendar', async () => {
    const events: string[] = [];
    const withPending = {
      ...business,
      googleCalendarId: 'pending-calendar',
      barbers: [{ id: 'ana', name: 'Ana', active: true, googleCalendarId: 'pending-calendar' }],
    };
    const runtime = createLocalRuntime({
      paths: {
        businessConfigPath: 'custom/negocio.json',
        sqliteDatabasePath: ':memory:',
      },
      deps: {
        loadBusiness: () => withPending,
        createCalendar: async () =>
          ({
            async listBusyAppointments() {
              return [];
            },
            async createReservationEvent() {
              return 'evt';
            },
            async deleteReservationEvent() {},
          }) as any,
        openStorage: () => openSqliteStorage(':memory:'),
        createWhatsApp: () => {
          throw new Error('WhatsApp no debe iniciarse con pending-calendar.');
        },
      },
      maintenanceIntervalMs: 60_000,
      onEvent: (event) => events.push(event.type),
    });

    await expect(runtime.start()).rejects.toThrow(/sin calendario/i);
    expect(events).toContain('calendar-missing');
    expect(events).not.toContain('calendar-ok');
  });
});
