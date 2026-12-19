import { describe, expect, it } from 'vitest';
import type { ConfiguracionNegocio } from '../../../packages/core/src/types.js';
import type { ReservationCalendar } from '../../../packages/core/src/reservations/reservation-calendar.js';
import { parseBusinessConfig } from '../../../packages/core/src/config/load-config.js';
import { ConversationCoordinator } from '../../../packages/core/src/conversation/coordinator.js';
import { MemoryConversationStore } from '../../../packages/core/src/conversation/memory-store.js';
import { withDefaultBarber } from './barber-test-config.js';

// Jueves; "mañana" = viernes 2026-10-16.
const now = new Date('2026-10-15T15:00:00.000Z');

const createBusiness = (
  opensAt = '06:00',
  closesAt = '19:00',
): ConfiguracionNegocio =>
  withDefaultBarber(
    parseBusinessConfig({
      businessId: 'business-1',
      nombre: 'Barbería',
      zonaHoraria: 'America/Bogota',
      whatsappNumero: '+573000000000',
      calendarId: 'calendar-1',
      servicios: [
        {
          id: 'cut-1',
          nombre: 'Corte de cabello',
          aliases: ['corte'],
          precio: 25_000,
          duracionMinutos: 30,
          activo: true,
        },
      ],
      horariosAtencion: {
        friday: [{ abreA: opensAt, cierraA: closesAt }],
      },
    }),
  );

const setup = (
  config: ConfiguracionNegocio = createBusiness(),
  calendar?: ReservationCalendar,
) => {
  const store = new MemoryConversationStore();
  const coordinator = new ConversationCoordinator(store, {
    now: () => now,
    idFactory: () => 'conversation-1',
    ...(calendar ? { calendar } : {}),
  });
  const say = (message: string) =>
    coordinator.handleMessage({
      business: config,
      contactId: 'contact-1',
      whatsappId: 'whatsapp-contact-1',
      customerPhone: '+573001112233',
      message,
    });
  return { say };
};

// Deja la reserva esperando la hora, con servicio y fecha ya guardados.
const untilTime = async (say: ReturnType<typeof setup>['say']) => {
  await say('Quiero un corte de cabello mañana');
};

const FRIDAY = new Date('2026-10-16T00:00:00.000Z');

describe('coordinador — hora ambigua cuando ambas o ninguna interpretación aplican', () => {
  it('«a las 6» en horario 06:00–19:00 pide aclarar mañana o tarde sin guardar hora', async () => {
    const { say } = setup();
    await untilTime(say);
    const result = await say('a las 6');

    expect(result.reply).toMatch(/Las 6 son de la mañana o de la tarde/);
    expect(result.nextField).toBe('requestedTime');
    expect(result.conversation.state).toBe('collecting-time');
    expect(result.conversation.data.requestedTime).toBeUndefined();
    expect(result.conversation.data.ambiguousTime).toEqual({
      hour: 6,
      minute: 0,
    });
    expect(result.conversation.data.startsAt).toBeUndefined();
    expect(result.conversation.data.serviceId).toBe('cut-1');
    expect(result.conversation.data.requestedDate).toEqual(FRIDAY);
  });

  it('usa «de la noche» en lugar de «de la tarde» para horas entre 7 y 11', async () => {
    const { say } = setup(createBusiness('08:00', '22:00'));
    await untilTime(say);
    const result = await say('9:00');

    expect(result.reply).toBe('¿Las 9 son de la mañana o de la noche?');
    expect(result.conversation.data.ambiguousTime).toEqual({
      hour: 9,
      minute: 0,
    });

    const clarified = await say('de la noche');
    expect(clarified.conversation.data.requestedTime).toBe('21:00');
    expect(clarified.nextField).toBe('customerName');
  });

  it('«de la tarde» completa 18:00 para las 6, valida y avanza al nombre', async () => {
    const { say } = setup();
    await untilTime(say);
    await say('a las 6');
    const result = await say('de la tarde');

    expect(result.conversation.data.requestedTime).toBe('18:00');
    expect(result.conversation.data.ambiguousTime).toBeUndefined();
    expect(result.conversation.data.startsAt?.toISOString()).toBe(
      '2026-10-16T23:00:00.000Z',
    );
    expect(result.conversation.data.endsAt?.toISOString()).toBe(
      '2026-10-16T23:30:00.000Z',
    );
    expect(result.conversation.data.occupiedEndsAt).toBeDefined();
    expect(result.nextField).toBe('customerName');
    expect(result.conversation.state).toBe('collecting-customer-data');
    expect(result.conversation.data.serviceId).toBe('cut-1');
    expect(result.conversation.data.requestedDate).toEqual(FRIDAY);
  });

  it.each(['pm', 'la tarde', 'en la tarde', 'tarde'])(
    'la aclaración «%s» resuelve las 6 a 18:00',
    async (clarification) => {
      const { say } = setup();
      await untilTime(say);
      await say('a las 6');
      const result = await say(clarification);

      expect(result.conversation.data.requestedTime).toBe('18:00');
      expect(result.nextField).toBe('customerName');
    },
  );

  it.each(['de la mañana', 'am', 'la mañana'])(
    'cuando ninguna cabe (a las 7 en 08:00–18:00), pide aclarar y «%s» rechaza 07:00 por fuera de horario',
    async (clarification) => {
      const { say } = setup(createBusiness('08:00', '18:00'));
      await untilTime(say);
      const asked = await say('a las 7');
      expect(asked.reply).toBe('¿Las 7 son de la mañana o de la noche?');

      const result = await say(clarification);
      expect(result.reply).toMatch(/horario de atención/i);
      expect(result.nextField).toBe('requestedTime');
      expect(result.conversation.state).toBe('collecting-time');
      expect(result.conversation.data.requestedTime).toBeUndefined();
      expect(result.conversation.data.ambiguousTime).toBeUndefined();
      expect(result.conversation.data.startsAt).toBeUndefined();
      expect(result.conversation.data.serviceId).toBe('cut-1');
      expect(result.conversation.data.requestedDate).toEqual(FRIDAY);
    },
  );

  it('tras rechazar la hora aclarada se puede dar otra y continuar', async () => {
    const { say } = setup(createBusiness('08:00', '18:00'));
    await untilTime(say);
    await say('a las 7');
    await say('am');
    const result = await say('3 pm');

    expect(result.conversation.data.requestedTime).toBe('15:00');
    expect(result.nextField).toBe('customerName');
  });

  it('una aclaración que no indica periodo vuelve a preguntar sin guardar hora', async () => {
    const { say } = setup();
    await untilTime(say);
    await say('a las 6');
    const result = await say('no sé');

    expect(result.reply).toMatch(/mañana o de la tarde/);
    expect(result.conversation.data.requestedTime).toBeUndefined();
    expect(result.conversation.data.ambiguousTime).toEqual({
      hour: 6,
      minute: 0,
    });
  });

  it('una hora completa posterior reemplaza la ambigua', async () => {
    const { say } = setup();
    await untilTime(say);
    await say('a las 6');
    const result = await say('mejor a las 5 pm');

    expect(result.conversation.data.requestedTime).toBe('17:00');
    expect(result.conversation.data.ambiguousTime).toBeUndefined();
  });

  it('una consulta de precio durante la aclaración la retoma sin perder datos', async () => {
    const { say } = setup();
    await untilTime(say);
    await say('a las 6');
    const result = await say('¿Cuánto cuesta el corte de cabello?');

    expect(result.reply).toContain('$25.000');
    expect(result.reply).toMatch(/mañana o de la tarde/);
    expect(result.conversation.data.ambiguousTime).toEqual({
      hour: 6,
      minute: 0,
    });
    expect(result.conversation.data.requestedTime).toBeUndefined();
  });
});

describe('coordinador — resolución automática por horario (Opción A)', () => {
  it('resuelve «9:00» a 09:00 sin repreguntar cuando el horario solo abre en la mañana y gasta una sola lectura de Calendar', async () => {
    let calendarCalls = 0;
    const calendar: ReservationCalendar = {
      async listBusyAppointments() {
        calendarCalls += 1;
        return [];
      },
      async createReservationEvent() {
        return 'event-1';
      },
      async deleteReservationEvent() {},
    };
    const { say } = setup(createBusiness('09:00', '12:00'), calendar);

    await say('Quiero un corte de cabello para mañana a las 3pm');
    expect(calendarCalls).toBe(0);

    const resolved = await say('9:00');
    expect(resolved.conversation.data.requestedTime).toBe('09:00');
    expect(resolved.conversation.data.ambiguousTime).toBeUndefined();
    expect(resolved.nextField).toBe('customerName');
    expect(resolved.conversation.state).toBe('collecting-customer-data');
    expect(calendarCalls).toBe(1);
  });

  it('resuelve «a las 4» a 16:00 automáticamente en horario 08:00–18:00', async () => {
    const { say } = setup(createBusiness('08:00', '18:00'));
    const result = await say('Quiero un corte de cabello mañana a las 4');

    expect(result.conversation.data.requestedTime).toBe('16:00');
    expect(result.conversation.data.ambiguousTime).toBeUndefined();
    expect(result.nextField).toBe('customerName');
  });

  it('conserva la ambigüedad cuando falta la fecha y la resuelve en cuanto recibe la fecha', async () => {
    const { say } = setup(createBusiness('09:00', '12:00'));
    const withoutDate = await say('Quiero un corte de cabello a las 9');

    expect(withoutDate.nextField).toBe('requestedDate');
    expect(withoutDate.conversation.data.ambiguousTime).toEqual({
      hour: 9,
      minute: 0,
    });
    expect(withoutDate.conversation.data.requestedTime).toBeUndefined();

    const withDate = await say('mañana');
    expect(withDate.conversation.data.requestedTime).toBe('09:00');
    expect(withDate.conversation.data.ambiguousTime).toBeUndefined();
    expect(withDate.nextField).toBe('customerName');
  });

  it('resuelve también en consulta independiente de disponibilidad', async () => {
    const { say } = setup(createBusiness('09:00', '12:00'));
    const inquiry = await say(
      '¿Tienes disponibilidad para un corte mañana a las 9?',
    );

    expect(inquiry.reply).toContain('9:00 a. m. está disponible');
    expect(inquiry.conversation.data.requestedTime).toBe('09:00');
  });
});

describe('coordinador — variantes de hora en una reserva', () => {
  it.each([
    ['a las 4 de la tarde', '16:00', 'customerName'],
    ['a las 4 pm', '16:00', 'customerName'],
    ['16:00', '16:00', 'customerName'],
    ['a las 16:00', '16:00', 'customerName'],
  ])('«%s» se acepta como %s', async (message, time, nextField) => {
    const { say } = setup(createBusiness('08:00', '18:00'));
    await untilTime(say);
    const result = await say(message);

    expect(result.conversation.data.requestedTime).toBe(time);
    expect(result.conversation.data.ambiguousTime).toBeUndefined();
    expect(result.nextField).toBe(nextField);
  });

  it.each(['a las 4 de la mañana', 'a las 4 am'])(
    '«%s» se rechaza por fuera del horario, sin guardar la hora',
    async (message) => {
      const { say } = setup(createBusiness('08:00', '18:00'));
      await untilTime(say);
      const result = await say(message);

      expect(result.reply).toMatch(/horario de atención/i);
      expect(result.conversation.data.requestedTime).toBeUndefined();
      expect(result.conversation.data.ambiguousTime).toBeUndefined();
      expect(result.nextField).toBe('requestedTime');
    },
  );

  it('la fecha, el servicio y la hora verdaderamente ambigua en un solo mensaje', async () => {
    const { say } = setup();
    const result = await say('Quiero un corte de cabello mañana a las 6');

    expect(result.conversation.data).toMatchObject({
      serviceId: 'cut-1',
      requestedDate: FRIDAY,
      ambiguousTime: { hour: 6, minute: 0 },
    });
    expect(result.conversation.data.requestedTime).toBeUndefined();
    expect(result.reply).toMatch(/mañana o de la tarde/);
    expect(result.nextField).toBe('requestedTime');
  });
});

describe('coordinador — cambiar la hora con una hora ambigua', () => {
  it('en awaiting-confirmation pide aclarar si ambas horas aplican, conserva datos y limpia derivados', async () => {
    const { say } = setup();
    const full = await say(
      'Quiero un corte de cabello mañana a las 3 pm, me llamo Carlos',
    );
    expect(full.conversation.state).toBe('awaiting-confirmation');

    const result = await say('quiero cambiar la hora a las 6');

    expect(result.reply).toMatch(/Las 6 son de la mañana o de la tarde/);
    expect(result.conversation.state).toBe('collecting-time');
    expect(result.conversation.data.requestedTime).toBeUndefined();
    expect(result.conversation.data.startsAt).toBeUndefined();
    expect(result.conversation.data.endsAt).toBeUndefined();
    expect(result.conversation.data.occupiedEndsAt).toBeUndefined();
    expect(result.conversation.data).toMatchObject({
      serviceId: 'cut-1',
      customerName: 'Carlos',
      requestedDate: FRIDAY,
    });

    const clarified = await say('de la tarde');
    expect(clarified.conversation.data.requestedTime).toBe('18:00');
    expect(clarified.conversation.state).toBe('awaiting-confirmation');
    expect(clarified.conversation.data.startsAt?.toISOString()).toBe(
      '2026-10-16T23:00:00.000Z',
    );
    expect(clarified.conversation.data.customerName).toBe('Carlos');
  });
});
