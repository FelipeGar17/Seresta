import { describe, expect, it } from 'vitest';
import { parseBusinessConfig } from '../../../packages/core/src/config/load-config.js';
import { ConversationCoordinator } from '../../../packages/core/src/conversation/coordinator.js';
import { MemoryConversationStore } from '../../../packages/core/src/conversation/memory-store.js';
import { MemoryReservationRepository } from '../../../packages/core/src/reservations/memory-reservation-repository.js';
import type { ReservationCalendar } from '../../../packages/core/src/reservations/reservation-calendar.js';
import type { ConfiguracionNegocio } from '../../../packages/core/src/types.js';

const now = new Date('2026-10-15T15:00:00.000Z');

const createBusiness = (
  barbers: NonNullable<ConfiguracionNegocio['barbers']>,
): ConfiguracionNegocio => {
  const business = parseBusinessConfig({
    businessId: 'business-1',
    nombre: 'Barbería',
    zonaHoraria: 'America/Bogota',
    whatsappNumero: '+573000000000',
    calendarId: 'calendar-global',
    servicios: [
      {
        id: 'cut-1',
        nombre: 'Corte',
        precio: 25_000,
        duracionMinutos: 30,
        activo: true,
      },
      {
        id: 'beard-1',
        nombre: 'Barba',
        precio: 15_000,
        duracionMinutos: 30,
        activo: true,
      },
    ],
    horariosAtencion: {
      friday: [{ abreA: '08:00', cierraA: '18:00' }],
    },
  });
  business.barbers = barbers;
  return business;
};

const createHarness = (
  business: ConfiguracionNegocio,
  calendar: ReservationCalendar,
  reservations: MemoryReservationRepository = new MemoryReservationRepository(),
) => {
  const coordinator = new ConversationCoordinator(
    new MemoryConversationStore(),
    {
      now: () => now,
      idFactory: () => 'conversation-1',
      reservations,
      calendar,
    },
  );
  const say = (message: string, contactId = 'contact-1') =>
    coordinator.handleMessage({
      business,
      contactId,
      whatsappId: `whatsapp-${contactId}`,
      message,
    });

  return { say, reservations, coordinator };
};

const emptyCalendar = (
  onList: (business: ConfiguracionNegocio) => void = () => {},
): ReservationCalendar => ({
  async listBusyAppointments(business) {
    onList(business);
    return [];
  },
  async createReservationEvent() {
    return 'event-1';
  },
  async deleteReservationEvent() {},
});

describe('selección de barbero', () => {
  it('pide elegir cuando hay varios y consulta la agenda elegida', async () => {
    const calendarIds: string[] = [];
    const business = createBusiness([
      {
        id: 'barber-ana',
        name: 'Ana',
        active: true,
        googleCalendarId: 'calendar-ana',
      },
      {
        id: 'barber-luis',
        name: 'Luis',
        active: true,
        googleCalendarId: 'calendar-luis',
      },
    ]);
    const { say } = createHarness(
      business,
      emptyCalendar((selectedBusiness) =>
        calendarIds.push(selectedBusiness.googleCalendarId),
      ),
    );

    const prompt = await say('Quiero un corte mañana a las 3 pm');
    expect(prompt.conversation.state).toBe('collecting-barber');
    expect(prompt.nextField).toBe('barberId');
    expect(prompt.conversation.data.barberId).toBeUndefined();
    expect(prompt.reply).toContain('1. Ana');
    expect(prompt.reply).toContain('2. Luis');

    const selected = await say('2');
    expect(selected.conversation.data.barberId).toBe('barber-luis');
    expect(calendarIds).toContain('calendar-luis');
  });

  it('pide barbero también en una consulta independiente de disponibilidad', async () => {
    const calendarIds: string[] = [];
    const business = createBusiness([
      {
        id: 'barber-ana',
        name: 'Ana',
        active: true,
        googleCalendarId: 'calendar-ana',
      },
      {
        id: 'barber-luis',
        name: 'Luis',
        active: true,
        googleCalendarId: 'calendar-luis',
      },
    ]);
    const { say } = createHarness(
      business,
      emptyCalendar((selectedBusiness) =>
        calendarIds.push(selectedBusiness.googleCalendarId),
      ),
    );

    const prompt = await say('¿Tienes disponibilidad para un corte mañana?');
    expect(prompt.conversation.state).toBe('collecting-barber');
    expect(prompt.reply).toContain('1. Ana');
    expect(prompt.reply).toContain('2. Luis');

    const result = await say('2');
    expect(result.conversation.intent).toBe('check-availability');
    expect(result.conversation.data.barberId).toBe('barber-luis');
    expect(calendarIds).toContain('calendar-luis');
  });

  it('filtra servicios y agenda al cambiar de barbero durante la reserva', async () => {
    const calendarIds: string[] = [];
    const business = createBusiness([
      {
        id: 'barber-ana',
        name: 'Ana',
        active: true,
        googleCalendarId: 'calendar-ana',
        serviceIds: ['cut-1'],
      },
      {
        id: 'barber-luis',
        name: 'Luis',
        active: true,
        googleCalendarId: 'calendar-luis',
        serviceIds: ['cut-1', 'beard-1'],
      },
    ]);
    const { say } = createHarness(
      business,
      emptyCalendar((selectedBusiness) =>
        calendarIds.push(selectedBusiness.googleCalendarId),
      ),
    );

    await say('Quiero un corte mañana a las 3 pm');
    const selected = await say('1');
    expect(selected.conversation.data.barberId).toBe('barber-ana');
    expect(calendarIds).toContain('calendar-ana');

    const summary = await say('Ana Pérez');
    expect(summary.conversation.state).toBe('awaiting-confirmation');
    expect(summary.reply).toContain('Barbero: Ana');

    const changed = await say('Con Luis');
    expect(changed.conversation.data.barberId).toBe('barber-luis');
    expect(changed.conversation.state).toBe('awaiting-confirmation');
    expect(changed.reply).toContain('Barbero: Luis');
    expect(calendarIds).toContain('calendar-luis');
  });

  it('solo ofrece servicios permitidos al barbero elegido', async () => {
    const business = createBusiness([
      {
        id: 'barber-ana',
        name: 'Ana',
        active: true,
        googleCalendarId: 'calendar-ana',
        serviceIds: ['cut-1'],
      },
      {
        id: 'barber-luis',
        name: 'Luis',
        active: true,
        googleCalendarId: 'calendar-luis',
        serviceIds: ['beard-1'],
      },
    ]);
    const { say } = createHarness(business, emptyCalendar());

    await say('Quiero agendar una cita');
    const selected = await say('2');

    expect(selected.conversation.state).toBe('collecting-service');
    expect(selected.reply).toContain('Barba');
    expect(selected.reply).not.toContain('Corte');
  });

  it('aplica el horario del barbero y conserva los cierres generales', async () => {
    const barberSchedule = createBusiness([
      {
        id: 'barber-ana',
        name: 'Ana',
        active: true,
        googleCalendarId: 'calendar-ana',
        businessHours: {
          friday: [{ opensAt: '08:00', closesAt: '18:00' }],
        },
      },
    ]);
    barberSchedule.closures = [
      { date: '2026-10-16', reason: 'Festivo' },
    ];
    const { say: sayOnClosure } = createHarness(
      barberSchedule,
      emptyCalendar(),
    );
    const closure = await sayOnClosure(
      'Quiero un corte mañana a las 3 pm',
    );
    expect(closure.reply).toMatch(/cerrado|cierre|festivo/i);

    const barberDayOff = createBusiness([
      {
        id: 'barber-ana',
        name: 'Ana',
        active: true,
        googleCalendarId: 'calendar-ana',
        businessHours: {
          monday: [{ opensAt: '08:00', closesAt: '18:00' }],
        },
      },
    ]);
    const { say: sayOnDayOff } = createHarness(
      barberDayOff,
      emptyCalendar(),
    );
    const dayOff = await sayOnDayOff(
      'Quiero un corte mañana a las 3 pm',
    );
    expect(dayOff.reply).toMatch(/horario|atiende/i);
  });

  it('al elegir barbero por nombre no lo toma como nombre del cliente ni marca dato no reconocido', async () => {
    const business = createBusiness([
      {
        id: 'barber-ana',
        name: 'Ana',
        active: true,
        googleCalendarId: 'calendar-ana',
      },
      {
        id: 'barber-luis',
        name: 'Luis',
        active: true,
        googleCalendarId: 'calendar-luis',
      },
    ]);
    const { say } = createHarness(business, emptyCalendar());

    const prompt = await say('Quiero un corte mañana a las 3 pm');
    expect(prompt.conversation.state).toBe('collecting-barber');

    const selected = await say('Luis');
    expect(selected.conversation.data.barberId).toBe('barber-luis');
    expect(selected.conversation.data.customerName).toBeUndefined();
    expect(selected.conversation.state).toBe('collecting-customer-data');
    expect(selected.reply).not.toContain('No logré reconocer ese dato');
  });

  it('al cambiar de barbero con servicio incompatible pide un servicio válido sin marcar error', async () => {
    const business = createBusiness([
      {
        id: 'barber-ana',
        name: 'Ana',
        active: true,
        googleCalendarId: 'calendar-ana',
        serviceIds: ['cut-1'],
      },
      {
        id: 'barber-luis',
        name: 'Luis',
        active: true,
        googleCalendarId: 'calendar-luis',
        serviceIds: ['beard-1'],
      },
    ]);
    const { say } = createHarness(business, emptyCalendar());

    await say('Quiero un corte mañana a las 3 pm con Ana');
    const changed = await say('Con Luis');

    expect(changed.conversation.data.barberId).toBe('barber-luis');
    expect(changed.conversation.data.serviceId).toBeUndefined();
    expect(changed.conversation.state).toBe('collecting-service');
    expect(changed.reply).toContain('Barba');
    expect(changed.reply).not.toContain('Corte');
    expect(changed.reply).not.toContain('No logré reconocer ese dato');
  });

  it('muestra el horario del barbero (no el general) cuando la hora queda fuera de su tramo', async () => {
    let calendarCalls = 0;
    const business = createBusiness([
      {
        id: 'barber-ana',
        name: 'Ana',
        active: true,
        googleCalendarId: 'calendar-ana',
        businessHours: {
          friday: [{ opensAt: '09:00', closesAt: '12:00' }],
        },
      },
    ]);
    const { say } = createHarness(
      business,
      emptyCalendar(() => {
        calendarCalls += 1;
      }),
    );

    const rejected = await say('Quiero un corte mañana a las 3 pm');
    expect(rejected.reply).toContain('09:00–12:00');
    expect(rejected.reply).not.toContain('08:00–18:00');
    expect(rejected.reply).not.toContain('Ej.: 3 pm');
    expect(rejected.reply).not.toContain('15:00');
    expect(rejected.reply).toContain(
      'p. ej. 10:30 a. m., 11:00 a. m. o 11:30 a. m.',
    );
    expect(calendarCalls).toBe(0);

    const misaligned = await say('9:15 am');
    expect(misaligned.reply).toContain(
      'p. ej. 9:00 a. m., 9:30 a. m. o 10:00 a. m.',
    );
    expect(misaligned.reply).not.toContain('Ej.: 3 pm');
    expect(calendarCalls).toBe(0);
  });

  it('reintenta la confirmación tras fallo parcial de calendario reutilizando la reserva pending', async () => {
    const business = createBusiness([
      {
        id: 'barber-ana',
        name: 'Ana',
        active: true,
        googleCalendarId: 'calendar-ana',
      },
    ]);
    const createdCalendarIds: string[] = [];
    let attempts = 0;
    const flakyCalendar: ReservationCalendar = {
      async listBusyAppointments() {
        return [];
      },
      async createReservationEvent(selectedBusiness, reservation) {
        attempts += 1;
        if (attempts === 1) {
          throw new Error('Timeout temporal de Calendar');
        }
        createdCalendarIds.push(selectedBusiness.googleCalendarId);
        return `event:${reservation.id}`;
      },
      async deleteReservationEvent() {},
    };
    const { say, reservations } = createHarness(business, flakyCalendar);

    await say('Quiero un corte mañana a las 3 pm, me llamo Carlos');
    await say('Sí, confirmar');

    await expect(say('Sí, confirmar')).rejects.toThrow(
      'Timeout temporal de Calendar',
    );
    const pending = await reservations.getById(
      'reservation:conversation-1:barber-ana',
    );
    expect(pending?.status).toBe('pending');
    expect(pending?.barberId).toBe('barber-ana');

    const confirmed = await say('Sí, confirmar');
    expect(confirmed.conversation.state).toBe('awaiting-acknowledgment');
    expect(createdCalendarIds).toEqual(['calendar-ana']);

    const saved = await reservations.getById(
      'reservation:conversation-1:barber-ana',
    );
    expect(saved?.status).toBe('confirmed');
    expect(saved?.googleCalendarEventId).toBe(
      'event:reservation:conversation-1:barber-ana',
    );
  });

  it('permite reservar la misma hora con barberos distintos pero bloquea ante una reserva legada sin barberId', async () => {
    const business = createBusiness([
      {
        id: 'barber-ana',
        name: 'Ana',
        active: true,
        googleCalendarId: 'calendar-ana',
      },
      {
        id: 'barber-luis',
        name: 'Luis',
        active: true,
        googleCalendarId: 'calendar-luis',
      },
    ]);
    const reservations = new MemoryReservationRepository();
    let conversationSeq = 0;
    const coordinator = new ConversationCoordinator(
      new MemoryConversationStore(),
      {
        now: () => now,
        idFactory: () => `conversation-${++conversationSeq}`,
        reservations,
        calendar: emptyCalendar(),
      },
    );
    const sayAs = (contactId: string, message: string) =>
      coordinator.handleMessage({
        business,
        contactId,
        whatsappId: `whatsapp-${contactId}`,
        message,
      });

    await sayAs('contact-1', 'Quiero un corte mañana a las 3 pm con Ana, me llamo Carlos');
    await sayAs('contact-1', 'Sí, confirmar');
    const anaConfirmed = await sayAs('contact-1', 'Sí, confirmar');
    expect(anaConfirmed.conversation.state).toBe('awaiting-acknowledgment');

    await sayAs('contact-2', 'Quiero un corte mañana a las 3 pm con Luis, me llamo Sofía');
    await sayAs('contact-2', 'Sí, confirmar');
    const luisConfirmed = await sayAs('contact-2', 'Sí, confirmar');
    expect(luisConfirmed.conversation.state).toBe('awaiting-acknowledgment');

    await reservations.create({
      id: 'legacy-1',
      businessId: 'business-1',
      contactId: 'contact-legacy',
      whatsappId: 'whatsapp-legacy',
      customerName: 'Legado',
      serviceId: 'cut-1',
      startsAt: new Date('2026-10-16T21:00:00.000Z'), // 16:00 America/Bogota
      endsAt: new Date('2026-10-16T21:30:00.000Z'),
      status: 'confirmed',
      createdAt: now,
      updatedAt: now,
    });

    const blockedByLegacy = await sayAs(
      'contact-3',
      'Quiero un corte mañana a las 4 pm con Luis, me llamo Pedro',
    );
    expect(blockedByLegacy.reply).toContain('ya está ocupado');
  });

  it('cancela citas de barberos archivados y citas legadas usando el calendario correspondiente', async () => {
    const business = createBusiness([
      {
        id: 'barber-archived',
        name: 'Mario',
        active: false,
        googleCalendarId: 'calendar-mario',
      },
      {
        id: 'barber-ana',
        name: 'Ana',
        active: true,
        googleCalendarId: 'calendar-ana',
      },
    ]);
    const deletedCalendarIds: string[] = [];
    const calendar: ReservationCalendar = {
      async listBusyAppointments() {
        return [];
      },
      async createReservationEvent() {
        return 'event-1';
      },
      async deleteReservationEvent(selectedBusiness) {
        deletedCalendarIds.push(selectedBusiness.googleCalendarId);
      },
    };
    const reservations = new MemoryReservationRepository();
    await reservations.create({
      id: 'res-archived',
      businessId: 'business-1',
      contactId: 'contact-1',
      whatsappId: 'whatsapp-contact-1',
      customerName: 'Carlos',
      barberId: 'barber-archived',
      serviceId: 'cut-1',
      startsAt: new Date('2026-10-16T20:00:00.000Z'),
      endsAt: new Date('2026-10-16T20:30:00.000Z'),
      status: 'confirmed',
      createdAt: now,
      updatedAt: now,
    });
    await reservations.create({
      id: 'res-legacy',
      businessId: 'business-1',
      contactId: 'contact-2',
      whatsappId: 'whatsapp-contact-2',
      customerName: 'Sofía',
      serviceId: 'cut-1',
      startsAt: new Date('2026-10-16T21:00:00.000Z'),
      endsAt: new Date('2026-10-16T21:30:00.000Z'),
      status: 'confirmed',
      createdAt: now,
      updatedAt: now,
    });

    const { say } = createHarness(business, calendar, reservations);

    const askArchived = await say('Quiero cancelar mi cita', 'contact-1');
    expect(askArchived.reply).toContain('Mario');
    const cancelledArchived = await say('Sí, cancelar', 'contact-1');
    expect(cancelledArchived.conversation.state).toBe('cancelled');
    expect((await reservations.getById('res-archived'))?.status).toBe(
      'cancelled',
    );

    await say('Quiero cancelar mi cita', 'contact-2');
    const cancelledLegacy = await say('Sí, cancelar', 'contact-2');
    expect(cancelledLegacy.conversation.state).toBe('cancelled');
    expect((await reservations.getById('res-legacy'))?.status).toBe(
      'cancelled',
    );

    expect(deletedCalendarIds).toEqual(['calendar-mario', 'calendar-global']);
  });
});
