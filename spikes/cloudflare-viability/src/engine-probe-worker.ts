import { parseBusinessConfig } from '../../../src/config/load-config.js';
import { ConversationCoordinator } from '../../../src/core/conversation/coordinator.js';
import { MemoryConversationStore } from '../../../src/core/conversation/memory-store.js';
import { MemoryReservationCalendar } from '../../../src/core/reservations/memory-reservation-calendar.js';

interface D1Result {
  success: boolean;
  meta?: { changes?: number };
}

interface D1PreparedStatement {
  bind(...values: (string | number)[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<D1Result>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface Env {
  DB: D1Database;
}

const BUSINESS = parseBusinessConfig({
  businessId: 'engine-probe-business',
  nombre: 'Barbería sintética',
  zonaHoraria: 'America/Bogota',
  whatsappNumero: '+570000000000',
  calendarId: 'synthetic-calendar',
  servicios: [
    {
      id: 'synthetic-service',
      nombre: 'Corte de cabello',
      aliases: ['corte'],
      precio: 0,
      duracionMinutos: 30,
      activo: true,
    },
  ],
  horariosAtencion: {
    wednesday: [{ abreA: '08:00', cierraA: '18:00' }],
  },
  barberos: [
    {
      id: 'synthetic-barber',
      nombre: 'Barbero sintético',
      activo: true,
      calendarId: 'synthetic-calendar',
    },
  ],
});

const conversations = new MemoryConversationStore();
const coordinator = new ConversationCoordinator(conversations, {
  calendar: new MemoryReservationCalendar(),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const jsonResponse = (
  status: number,
  body: Record<string, unknown>,
): Response => Response.json(body, { status });

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/probe') {
      return new Response('Not found', { status: 404 });
    }
    if (request.method !== 'POST') {
      return new Response('Method not allowed', {
        status: 405,
        headers: { Allow: 'POST' },
      });
    }

    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse(400, { error: 'Invalid JSON' });
    }
    if (
      !isRecord(payload) ||
      typeof payload.messageId !== 'string' ||
      payload.messageId.trim() === '' ||
      payload.messageId.length > 200 ||
      typeof payload.message !== 'string' ||
      payload.message.trim() === '' ||
      payload.message.length > 1000
    ) {
      return jsonResponse(400, {
        error: 'Expected a messageId and a message of at most 1000 characters',
      });
    }

    const turn = await coordinator.handleMessage({
      business: BUSINESS,
      contactId: 'synthetic-contact',
      whatsappId: 'synthetic-whatsapp',
      messageId: payload.messageId,
      message: payload.message,
    });

    const inserted = await env.DB.prepare(
      `INSERT OR IGNORE INTO engine_probe_runs
        (message_id, business_id, conversation_id, recorded_at)
       VALUES (?, ?, ?, ?)`,
    )
      .bind(
        payload.messageId,
        BUSINESS.businessId,
        turn.conversation.id,
        new Date().toISOString(),
      )
      .run();
    if (!inserted.success) {
      return jsonResponse(503, { error: 'Could not write probe metadata to D1' });
    }

    const count = await env.DB.prepare(
      'SELECT COUNT(*) AS run_count FROM engine_probe_runs',
    ).first<{ run_count: number }>();
    if (!count) {
      return jsonResponse(503, { error: 'Could not read probe metadata from D1' });
    }

    return jsonResponse(200, {
      status: 'processed',
      businessId: BUSINESS.businessId,
      conversationId: turn.conversation.id,
      conversationState: turn.conversation.state,
      reply: turn.reply,
      d1RunCount: count.run_count,
    });
  },
};

export default worker;
