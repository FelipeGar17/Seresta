import { describe, expect, it, vi } from 'vitest';
import type { ConfiguracionNegocio, Reservation } from '../../../../packages/core/src/types.js';
import {
  CalendarAccessError,
  checkBarberCalendars,
  createBarberCalendarInConfig,
  createGoogleCalendarEventId,
  GoogleCalendarConnector,
  toCalendarListItems,
  type GoogleCalendarApi,
} from '../../../../apps/local/src/connectors/google-calendar/google-calendar-connector.js';

const business: ConfiguracionNegocio = {
  businessId: 'business-1',
  name: 'Barbería',
  timezone: 'America/Bogota',
  whatsappNumber: '+573000000000',
  googleCalendarId: 'calendar-1',
  services: [
    {
      id: 'cut-1',
      businessId: 'business-1',
      name: 'Corte',
      price: 20_000,
      durationMinutes: 30,
      active: true,
    },
  ],
};

const reservation: Reservation = {
  id: 'reservation-1',
  businessId: business.businessId,
  contactId: 'contact-1@lid',
  whatsappId: '573000000001@c.us',
  customerPhone: '+573000000001',
  customerName: 'Ana',
  serviceId: 'cut-1',
  startsAt: new Date('2026-10-16T20:00:00.000Z'),
  endsAt: new Date('2026-10-16T20:30:00.000Z'),
  status: 'pending',
  createdAt: new Date('2026-10-15T15:00:00.000Z'),
  updatedAt: new Date('2026-10-15T15:00:00.000Z'),
};

describe('GoogleCalendarConnector', () => {
  it('consulta intervalos ocupados excluyendo el evento de la misma reserva', async () => {
    const listBusy = vi.fn<GoogleCalendarApi['listBusy']>().mockResolvedValue([
      {
        start: '2026-10-16T20:00:00.000Z',
        end: '2026-10-16T20:30:00.000Z',
      },
    ]);
    const api: GoogleCalendarApi = {
      listBusy,
      getEvent: vi.fn().mockResolvedValue(null),
      insertEvent: vi.fn(),
      deleteEvent: vi.fn(),
    };
    const connector = new GoogleCalendarConnector(api);
    const from = new Date('2026-10-16T05:00:00.000Z');
    const to = new Date('2026-10-17T05:00:00.000Z');

    await expect(
      connector.listBusyAppointments(business, from, to, reservation.id),
    ).resolves.toEqual([
      {
        startsAt: new Date('2026-10-16T20:00:00.000Z'),
        endsAt: new Date('2026-10-16T20:30:00.000Z'),
        durationMinutes: 30,
      },
    ]);
    expect(listBusy).toHaveBeenCalledWith(
      business.googleCalendarId,
      from,
      to,
      business.timezone,
      createGoogleCalendarEventId(reservation.id),
    );
  });

  it('crea un calendario secundario a través de la API de Google', async () => {
    const api: GoogleCalendarApi = {
      listBusy: vi.fn(),
      getEvent: vi.fn(),
      insertEvent: vi.fn(),
      deleteEvent: vi.fn(),
      createSecondaryCalendar: vi.fn(async () => ({ id: 'cal-negocio' })),
    };
    const connector = new GoogleCalendarConnector(api);

    await expect(
      connector.createSecondaryCalendar('Mi negocio - Citas', 'America/Bogota'),
    ).resolves.toEqual({ id: 'cal-negocio' });
    expect(api.createSecondaryCalendar).toHaveBeenCalledWith(
      'Mi negocio - Citas',
      'America/Bogota',
    );
  });

  it('reutiliza el evento determinístico al reintentar una creación', async () => {
    const events = new Map<
      string,
      { id: string; extendedProperties: { private: Record<string, string> } }
    >();
    const api: GoogleCalendarApi = {
      listBusy: vi.fn().mockResolvedValue([]),
      getEvent: vi.fn(async (_calendarId, eventId) => events.get(eventId) ?? null),
      insertEvent: vi.fn(async (_calendarId, event) => {
        const created = {
          id: event.id,
          extendedProperties: event.extendedProperties,
        };
        events.set(event.id, created);
        return created;
      }),
      deleteEvent: vi.fn().mockResolvedValue(undefined),
    };
    const connector = new GoogleCalendarConnector(api);

    const first = await connector.createReservationEvent(business, reservation);
    const retried = await connector.createReservationEvent(
      business,
      reservation,
    );

    expect(retried).toBe(first);
    expect(first).toBe(createGoogleCalendarEventId(reservation.id));
    expect(api.insertEvent).toHaveBeenCalledTimes(1);
    expect(api.getEvent).toHaveBeenCalledTimes(2);
  });

  it('rechaza intervalos inválidos que devuelva la fuente de agenda', async () => {
    const connector = new GoogleCalendarConnector({
      listBusy: vi.fn().mockResolvedValue([
        { start: 'fecha-invalida', end: '2026-10-16T20:30:00.000Z' },
      ]),
      getEvent: vi.fn().mockResolvedValue(null),
      insertEvent: vi.fn(),
      deleteEvent: vi.fn(),
    });

    await expect(
      connector.listBusyAppointments(
        business,
        new Date('2026-10-16T05:00:00.000Z'),
        new Date('2026-10-17T05:00:00.000Z'),
      ),
    ).rejects.toThrow(/intervalo inválido/i);
  });
});

describe('calendarios de barberos', () => {
  const config = {
    nombre: 'Barbería',
    zonaHoraria: 'America/Bogota',
    barberos: [
      { id: 'ana', nombre: 'Ana', activo: true, calendarId: 'cal-ana' },
      { id: 'beto', nombre: 'Beto', activo: true, calendarId: 'cal-beto' },
      { id: 'carla', nombre: 'Carla', activo: false, calendarId: 'cal-carla' },
    ],
  };

  it('informa cuáles calendarios siguen existiendo y omite barberos inactivos', async () => {
    const reader = {
      getCalendarMetadata: vi.fn(async (calendarId: string) =>
        calendarId === 'cal-ana' ? { id: calendarId } : null,
      ),
    };

    const items = await checkBarberCalendars(reader, config);

    expect(items).toEqual([
      { barberId: 'ana', barberName: 'Ana', calendarId: 'cal-ana', state: 'ok' },
      {
        barberId: 'beto',
        barberName: 'Beto',
        calendarId: 'cal-beto',
        state: 'missing',
        message: expect.stringMatching(/no encuentra/i),
      },
    ]);
    expect(reader.getCalendarMetadata).toHaveBeenCalledTimes(2);
  });

  it('distingue un calendario sin permisos de uno eliminado', async () => {
    const reader = {
      getCalendarMetadata: vi.fn(async () => {
        throw new CalendarAccessError('Sin acceso al calendario', 'cal-ana', 403, 'forbidden');
      }),
    };

    const items = await checkBarberCalendars(reader, config);

    expect(items[0]).toMatchObject({ barberId: 'ana', state: 'forbidden' });
    expect(items[1]).toMatchObject({ barberId: 'beto', state: 'forbidden' });
  });

  it('detecta un calendario que ya no aparece en la lista de la cuenta', async () => {
    const reader = {
      getCalendarMetadata: vi.fn(async (calendarId: string) => ({ id: calendarId })),
      listCalendars: vi.fn(async () => [{ id: 'cal-ana' }]),
    };

    const items = await checkBarberCalendars(reader, config);

    expect(items[0]).toMatchObject({ barberId: 'ana', state: 'ok' });
    expect(items[1]).toMatchObject({ barberId: 'beto', state: 'missing' });
    expect(items[1]?.message).toMatch(/ya no aparece en tu lista/i);
  });

  it('marca como eliminado un calendario que la lista aún devuelve como borrado', async () => {
    const reader = {
      // Google puede seguir resolviendo metadatos de un calendario en papelera.
      getCalendarMetadata: vi.fn(async (calendarId: string) => ({ id: calendarId })),
      listCalendars: vi.fn(async () => [
        { id: 'cal-ana' },
        { id: 'cal-beto', deleted: true },
      ]),
    };

    const items = await checkBarberCalendars(reader, config);

    expect(items[0]).toMatchObject({ barberId: 'ana', state: 'ok' });
    expect(items[1]).toMatchObject({ barberId: 'beto', state: 'missing' });
  });

  it('acepta la configuración normalizada del runtime (barbers)', async () => {
    const reader = {
      getCalendarMetadata: vi.fn(async (calendarId: string) => ({ id: calendarId })),
    };
    const normalized = {
      barbers: [
        { id: 'ana', name: 'Ana', active: true, googleCalendarId: 'cal-ana' },
      ],
    };

    const items = await checkBarberCalendars(reader, normalized);

    expect(items).toEqual([
      { barberId: 'ana', barberName: 'Ana', calendarId: 'cal-ana', state: 'ok' },
    ]);
  });

  it('marca como pendiente a un barbero activo sin calendario', async () => {
    const reader = {
      getCalendarMetadata: vi.fn(async (calendarId: string) => ({ id: calendarId })),
    };
    const withUnlinked = {
      ...config,
      barberos: [
        { id: 'ana', nombre: 'Ana', activo: true, calendarId: 'cal-ana' },
        { id: 'beto', nombre: 'Beto', activo: true },
      ],
    };

    const items = await checkBarberCalendars(reader, withUnlinked);

    expect(items[1]).toMatchObject({ barberId: 'beto', calendarId: '', state: 'unlinked' });
  });

  it('crea un calendario nuevo para el barbero y comparte si tiene correo', async () => {
    const writer = {
      createSecondaryCalendar: vi.fn(async () => ({ id: 'cal-nueva' })),
      setCalendarAcl: vi.fn(async () => undefined),
    };
    const withEmail = {
      ...config,
      calendarId: '',
      barberos: [
        { id: 'ana', nombre: 'Ana', activo: true, calendarId: 'cal-ana', email: 'ana@example.com' },
      ],
    };

    const result = await createBarberCalendarInConfig(writer, withEmail, 'ana');

    expect(writer.createSecondaryCalendar).toHaveBeenCalledWith(
      'Barbería - Ana',
      'America/Bogota',
    );
    expect(writer.setCalendarAcl).toHaveBeenCalledWith('cal-nueva', 'ana@example.com', 'writer');
    expect(result).toMatchObject({
      updated: true,
      calendarId: 'cal-nueva',
      shared: true,
    });
    expect(result.config).toMatchObject({
      calendarId: 'cal-nueva',
      barberos: [expect.objectContaining({ id: 'ana', calendarId: 'cal-nueva' })],
    });
    // No muta la configuración recibida.
    expect(withEmail.barberos[0].calendarId).toBe('cal-ana');
  });

  it('actualiza también el calendarId raíz si apuntaba al calendario eliminado que se reemplaza', async () => {
    const writer = {
      createSecondaryCalendar: vi.fn(async () => ({ id: 'cal-nueva' })),
      setCalendarAcl: vi.fn(async () => undefined),
    };
    const withStaleRoot = {
      ...config,
      calendarId: 'cal-ana-eliminado',
      barberos: [
        { id: 'ana', nombre: 'Ana', activo: true, calendarId: 'cal-ana-eliminado' },
      ],
    };

    const result = await createBarberCalendarInConfig(writer, withStaleRoot, 'ana');

    expect(result.config).toMatchObject({
      calendarId: 'cal-nueva',
      barberos: [expect.objectContaining({ id: 'ana', calendarId: 'cal-nueva' })],
    });
  });

  it('rechaza crear el calendario de un barbero inexistente', async () => {
    const writer = {
      createSecondaryCalendar: vi.fn(async () => ({ id: 'cal-nueva' })),
      setCalendarAcl: vi.fn(async () => undefined),
    };

    await expect(createBarberCalendarInConfig(writer, config, 'nadie')).rejects.toThrow(
      /No se encontró el barbero/i,
    );
    expect(writer.createSecondaryCalendar).not.toHaveBeenCalled();
  });
});

describe('toCalendarListItems', () => {
  it('descarta calendarios eliminados o de solo lectura y normaliza los campos', () => {
    expect(
      toCalendarListItems([
        { id: 'cal-ana', summary: 'Ana', primary: false, accessRole: 'owner' },
        { id: 'cal-compartido', summary: 'Equipo', primary: false, accessRole: 'writer' },
        { id: 'cal-festivos', summary: 'Festivos', primary: false, accessRole: 'reader' },
        { id: 'cal-libre', summary: 'Ocupado', primary: false, accessRole: 'freeBusyReader' },
        { id: 'cal-viejo', summary: 'Viejo', deleted: true },
        { id: null, summary: 'Sin id' },
      ]),
    ).toEqual([
      { id: 'cal-ana', summary: 'Ana', primary: false, accessRole: 'owner' },
      { id: 'cal-compartido', summary: 'Equipo', primary: false, accessRole: 'writer' },
    ]);
  });

  it('tolera una lista vacía o ausente', () => {
    expect(toCalendarListItems([])).toEqual([]);
    expect(toCalendarListItems(undefined)).toEqual([]);
  });
});
