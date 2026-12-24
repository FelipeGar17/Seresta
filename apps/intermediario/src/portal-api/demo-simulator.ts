import {
  BUSINESS_PROFILES,
  DEFAULT_BUSINESS_TYPE,
  normalizeBusinessType,
} from '../../../../packages/core/src/config/business-profiles.js';
import { parseBusinessConfig } from '../../../../packages/core/src/config/load-config.js';
import { ConversationCoordinator } from '../../../../packages/core/src/conversation/coordinator.js';
import { MemoryConversationStore } from '../../../../packages/core/src/conversation/memory-store.js';
import { MemoryReservationCalendar } from '../../../../packages/core/src/reservations/memory-reservation-calendar.js';
import { MemoryReservationRepository } from '../../../../packages/core/src/reservations/memory-reservation-repository.js';
import type { BusinessType } from '../../../../packages/core/src/types.js';

export interface DemoChatTurnInput {
  role: 'user';
  text: string;
}

export interface DemoChatRequest {
  businessType?: string;
  history?: DemoChatTurnInput[];
  message: string;
}

export interface DemoChatResponse {
  businessType: BusinessType;
  businessName: string;
  reply: string;
  state: string;
  intent: string;
}

const DEMO_STAFF_NAMES: Record<BusinessType, [string, string]> = {
  barberia: ['Mateo', 'Cristian'],
  peluqueria: ['Valentina', 'Camila'],
  unas: ['Sofía', 'Daniela'],
  estetica: ['Laura', 'Mariana'],
  odontologia: ['Dra. Camila', 'Dr. Andrés'],
  consultorio: ['Dr. Santiago', 'Dra. Paula'],
  otro: ['Alejandro', 'Natalia'],
};

const MAX_HISTORY_TURNS = 12;
const MAX_MESSAGE_CHARS = 280;

const buildDemoBusinessConfig = (businessType: BusinessType) => {
  const profile = BUSINESS_PROFILES[businessType];
  const [staffOne, staffTwo] = DEMO_STAFF_NAMES[businessType];
  const businessName = `Demo ${profile.displayName} Seresta`;

  return parseBusinessConfig({
    businessId: `demo-${businessType}`,
    nombre: businessName,
    tipoNegocio: businessType,
    etiquetaProfesional: {
      singular: profile.staffLabel.singular,
      plural: profile.staffLabel.plural,
    },
    zonaHoraria: 'America/Bogota',
    whatsappNumero: '+573000000000',
    calendarId: `demo-calendar-${businessType}`,
    servicios: profile.suggestedServices.map((srv) => ({
      id: srv.id,
      nombre: srv.name,
      aliases: [...srv.aliases],
      precio: srv.suggestedPriceCop,
      duracionMinutos: srv.durationMinutes,
      activo: true,
    })),
    barberos: [
      { id: 'demo-staff-1', nombre: staffOne, activo: true },
      { id: 'demo-staff-2', nombre: staffTwo, activo: true },
    ],
    horariosAtencion: {
      monday: [
        { abreA: '09:00', cierraA: '12:30' },
        { abreA: '14:00', cierraA: '19:00' },
      ],
      tuesday: [
        { abreA: '09:00', cierraA: '12:30' },
        { abreA: '14:00', cierraA: '19:00' },
      ],
      wednesday: [
        { abreA: '09:00', cierraA: '12:30' },
        { abreA: '14:00', cierraA: '19:00' },
      ],
      thursday: [
        { abreA: '09:00', cierraA: '12:30' },
        { abreA: '14:00', cierraA: '19:00' },
      ],
      friday: [
        { abreA: '09:00', cierraA: '12:30' },
        { abreA: '14:00', cierraA: '19:00' },
      ],
      saturday: [{ abreA: '09:00', cierraA: '18:00' }],
    },
    politicaReservas: {
      anticipacionMinimaMinutos: 30,
      maximoDiasAnticipacion: 30,
      intervaloAgendaMinutos: 30,
    },
  });
};

/**
 * Ejecuta una conversación efímera 100 % en memoria contra el `ConversationCoordinator`
 * real de `packages/core/src/`, sin tocar D1, Meta ni Google Calendar.
 * Reconstruye el contexto reproduciendo el historial reciente del visitante.
 */
export const runPublicDemoChatTurn = async (
  input: DemoChatRequest,
  now = new Date(),
): Promise<DemoChatResponse> => {
  const message = input.message.trim().slice(0, MAX_MESSAGE_CHARS);
  if (!message) {
    throw new Error('Escribe un mensaje para probar el asistente.');
  }

  const businessType: BusinessType =
    (input.businessType ? normalizeBusinessType(input.businessType) : undefined) ??
    DEFAULT_BUSINESS_TYPE;

  const business = buildDemoBusinessConfig(businessType);
  const store = new MemoryConversationStore();
  const reservations = new MemoryReservationRepository();
  const calendar = new MemoryReservationCalendar();

  const recentHistory = (input.history ?? [])
    .filter((turn) => turn.role === 'user' && typeof turn.text === 'string' && turn.text.trim().length > 0)
    .slice(-MAX_HISTORY_TURNS);

  const allUserTurns = [...recentHistory.map((t) => t.text.trim().slice(0, MAX_MESSAGE_CHARS)), message];

  // Escalonar las marcas de tiempo en segundos recientes para conservar continuidad
  const baseTimeMs = now.getTime() - allUserTurns.length * 15_000;
  let turnIndex = 0;

  const coordinator = new ConversationCoordinator(store, {
    reservations,
    calendar,
    now: () => new Date(baseTimeMs + turnIndex * 15_000),
    idFactory: () => `demo-conv-${businessType}`,
  });

  let lastReply = '';
  let lastState = 'idle';
  let lastIntent = 'unknown';

  for (const userText of allUserTurns) {
    turnIndex += 1;
    const receivedAt = new Date(baseTimeMs + turnIndex * 15_000);
    const result = await coordinator.handleMessage({
      business,
      contactId: 'demo-visitor',
      whatsappId: 'demo-visitor',
      customerPhone: '+573000000001',
      messageId: `demo-msg-${turnIndex}`,
      receivedAt,
      message: userText,
    });
    lastReply = result.reply;
    lastState = result.conversation.state;
    lastIntent = result.conversation.intent;
  }

  return {
    businessType,
    businessName: business.name,
    reply: lastReply,
    state: lastState,
    intent: lastIntent,
  };
};
