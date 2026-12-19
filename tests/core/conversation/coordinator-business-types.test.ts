import { describe, expect, it } from 'vitest';
import { parseBusinessConfig } from '../../../packages/core/src/config/load-config.js';
import { ConversationCoordinator } from '../../../packages/core/src/conversation/coordinator.js';
import { MemoryConversationStore } from '../../../packages/core/src/conversation/memory-store.js';
import { MemoryReservationRepository } from '../../../packages/core/src/reservations/memory-reservation-repository.js';
import type { ReservationCalendar } from '../../../packages/core/src/reservations/reservation-calendar.js';
import type { ConfiguracionNegocio } from '../../../packages/core/src/types.js';

const now = new Date('2026-10-15T15:00:00.000Z');

const emptyCalendar = (): ReservationCalendar => ({
  async listBusyAppointments() {
    return [];
  },
  async createReservationEvent() {
    return 'event-1';
  },
  async deleteReservationEvent() {},
});

const createHarness = (business: ConfiguracionNegocio) => {
  const coordinator = new ConversationCoordinator(
    new MemoryConversationStore(),
    {
      now: () => now,
      idFactory: () => 'conv-rubro-1',
      reservations: new MemoryReservationRepository(),
      calendar: emptyCalendar(),
    },
  );
  const say = (message: string) =>
    coordinator.handleMessage({
      business,
      contactId: 'contact-1',
      whatsappId: 'whatsapp-contact-1',
      message,
    });
  return { say };
};

describe('coordinador — soporte multi-rubro', () => {
  it('mantiene barbería por defecto cuando no se configura tipoNegocio', async () => {
    const business = parseBusinessConfig({
      businessId: 'barber-default-1',
      nombre: 'Barbería Clásica',
      zonaHoraria: 'America/Bogota',
      whatsappNumero: '+573000000000',
      calendarId: 'cal-global',
      servicios: [
        {
          id: 'corte',
          nombre: 'Corte de cabello',
          precio: 25_000,
          duracionMinutos: 30,
          activo: true,
        },
      ],
      horariosAtencion: {
        friday: [{ abreA: '09:00', cierraA: '18:00' }],
      },
      barberos: [
        { id: 'b1', nombre: 'Cristian', calendarId: 'cal-1' },
        { id: 'b2', nombre: 'Pedro', calendarId: 'cal-2' },
      ],
    });
    const { say } = createHarness(business);

    const prompt = await say('Quiero agendar una cita');
    expect(prompt.reply).toContain('✂️ ¿Con qué barbero deseas atenderte?');

    await say('1');
    await say('Corte de cabello mañana a las 10 am, me llamo Mateo');
    const finalPrompt = await say('Sí, confirmar');
    expect(finalPrompt.reply).toContain('• 💈 Barbero: Cristian');
  });

  it('adapta prompts, resumen, errores y sinónimos de cambio para odontología', async () => {
    const business = parseBusinessConfig({
      businessId: 'dental-1',
      nombre: 'Clínica Sonrisa',
      tipoNegocio: 'odontologia',
      zonaHoraria: 'America/Bogota',
      whatsappNumero: '+573000000001',
      calendarId: 'cal-dental',
      servicios: [
        {
          id: 'limpieza',
          nombre: 'Limpieza dental',
          aliases: ['profilaxis'],
          precio: 90_000,
          duracionMinutos: 45,
          activo: true,
        },
      ],
      horariosAtencion: {
        friday: [{ abreA: '08:00', cierraA: '17:00' }],
      },
      profesionales: [
        { id: 'doc-gomez', nombre: 'Dra. Gómez', calendarId: 'cal-gomez' },
        { id: 'doc-ruiz', nombre: 'Dr. Ruiz', calendarId: 'cal-ruiz' },
        { id: 'doc-inactivo', nombre: 'Dr. Vargas', activo: false },
      ],
    });
    const { say } = createHarness(business);

    const unavailableMention = await say(
      'Quiero una limpieza dental mañana a las 10 am con Dr. Vargas',
    );
    expect(unavailableMention.reply).toContain(
      'Ese odontólogo no está disponible para nuevas citas.',
    );
    expect(unavailableMention.reply).toContain(
      '🦷 ¿Con qué odontólogo deseas atenderte?',
    );
    expect(unavailableMention.reply).not.toContain('✂️');

    await say('1');
    const summary = await say('Camila Ríos');
    expect(summary.conversation.state).toBe('awaiting-confirmation');
    expect(summary.reply).toContain('• 🦷 Servicio: Limpieza dental');
    expect(summary.reply).toContain('• 🦷 Odontólogo: Dra. Gómez');
    expect(summary.reply).not.toContain('💈');

    const askChange = await say('Quiero cambiar un dato');
    expect(askChange.reply).toContain('el odontólogo');

    const changeByRoleReply = await say('con otro doctor');
    expect(changeByRoleReply.conversation.state).toBe('collecting-barber');
    expect(changeByRoleReply.reply).toContain(
      '🦷 ¿Con qué odontólogo deseas atenderte?',
    );

    const switched = await say('2');
    expect(switched.conversation.data.barberId).toBe('doc-ruiz');
    expect(switched.reply).toContain('• 🦷 Odontólogo: Dr. Ruiz');
  });

  it('adapta etiquetas y cambio de manicurista para estudio de uñas', async () => {
    const business = parseBusinessConfig({
      businessId: 'nails-1',
      nombre: 'Velvet Nails',
      tipoNegocio: 'uñas',
      zonaHoraria: 'America/Bogota',
      whatsappNumero: '+573000000002',
      calendarId: 'cal-nails',
      servicios: [
        {
          id: 'semi',
          nombre: 'Manicura semipermanente',
          aliases: ['semipermanente'],
          precio: 45_000,
          duracionMinutos: 60,
          activo: true,
        },
      ],
      horariosAtencion: {
        friday: [{ abreA: '09:00', cierraA: '18:00' }],
      },
      equipo: [
        { id: 'val', nombre: 'Valentina', calendarId: 'cal-val' },
        { id: 'lau', nombre: 'Laura', calendarId: 'cal-lau' },
      ],
    });
    const { say } = createHarness(business);

    const prompt = await say('Quiero semipermanente mañana a las 2 pm');
    expect(prompt.reply).toContain(
      '💅 ¿Con qué manicurista deseas atenderte?',
    );

    await say('1');
    const summary = await say('Mariana');
    expect(summary.reply).toContain('• 💅 Manicurista: Valentina');

    const changed = await say('Quiero cambiar de manicurista');
    expect(changed.conversation.state).toBe('collecting-barber');
    expect(changed.reply).toContain(
      '💅 ¿Con qué manicurista deseas atenderte?',
    );
  });

  it('soporta rubro «otro» con etiquetaProfesional personalizada y cambio dinámico', async () => {
    const business = parseBusinessConfig({
      businessId: 'physio-1',
      nombre: 'Centro FisioVital',
      tipoNegocio: 'otro',
      etiquetaProfesional: {
        singular: 'fisioterapeuta',
        plural: 'fisioterapeutas',
      },
      zonaHoraria: 'America/Bogota',
      whatsappNumero: '+573000000003',
      calendarId: 'cal-physio',
      servicios: [
        {
          id: 'sesion',
          nombre: 'Sesión de rehabilitación',
          aliases: ['rehabilitacion'],
          precio: 80_000,
          duracionMinutos: 45,
          activo: true,
        },
      ],
      horariosAtencion: {
        friday: [{ abreA: '08:00', cierraA: '16:00' }],
      },
      profesionales: [
        { id: 'fisio-1', nombre: 'Andrés', calendarId: 'cal-f1' },
        { id: 'fisio-2', nombre: 'Paula', calendarId: 'cal-f2' },
      ],
    });
    const { say } = createHarness(business);

    const prompt = await say('Quiero agendar rehabilitación mañana a las 9 am');
    expect(prompt.reply).toContain(
      '📅 ¿Con qué fisioterapeuta deseas atenderte?',
    );

    await say('Andrés');
    const summary = await say('Julián');
    expect(summary.reply).toContain('• 👤 Fisioterapeuta: Andrés');

    const switchCustom = await say('Prefiero cambiar de fisioterapeuta');
    expect(switchCustom.conversation.state).toBe('collecting-barber');
    expect(switchCustom.reply).toContain(
      '📅 ¿Con qué fisioterapeuta deseas atenderte?',
    );
  });

  it('usa el plural del rubro cuando ningún profesional está activo o sin calendario', async () => {
    const noActive = parseBusinessConfig({
      businessId: 'dental-empty',
      nombre: 'Clínica Sin Agenda',
      tipoNegocio: 'odontologia',
      zonaHoraria: 'America/Bogota',
      whatsappNumero: '+573000000004',
      calendarId: 'cal-empty',
      servicios: [
        {
          id: 'val',
          nombre: 'Valoración',
          precio: 50_000,
          duracionMinutos: 30,
          activo: true,
        },
      ],
      horariosAtencion: {
        friday: [{ abreA: '08:00', cierraA: '12:00' }],
      },
      profesionales: [{ id: 'd1', nombre: 'Dra. Gómez', activo: false }],
    });
    const { say } = createHarness(noActive);

    const reply = await say('Quiero agendar valoración mañana a las 9 am');
    expect(reply.reply).toContain(
      'En este momento no hay odontólogos activos para atender la solicitud.',
    );
  });
});
