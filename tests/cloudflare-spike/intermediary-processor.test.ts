import { describe, expect, it } from 'vitest';
import { parseBusinessConfig } from '../../src/config/load-config.js';
import { ConversationCoordinator } from '../../src/core/conversation/coordinator.js';
import { MemoryConversationStore } from '../../src/core/conversation/memory-store.js';
import { MemoryReservationCalendar } from '../../src/core/reservations/memory-reservation-calendar.js';
import { MemoryReservationRepository } from '../../src/core/reservations/memory-reservation-repository.js';
import { rememberConfirmedBusiness } from '../../spikes/cloudflare-viability/src/business-resolver.js';
import {
  IntermediaryMessageProcessor,
  type LastBusinessMemoryPort,
} from '../../spikes/cloudflare-viability/src/intermediary-processor.js';
import { parseWebhookEvents } from '../../spikes/cloudflare-viability/src/webhook-events.js';
import type { NormalizedTextMessage } from '../../spikes/cloudflare-viability/src/webhook-events.js';
import { withDefaultBarber } from '../core/conversation/barber-test-config.js';

const NOW = new Date('2026-11-17T22:15:00.000Z');
const CUSTOMER_KEY = `v1_${'a'.repeat(64)}`;
const BUSINESS = withDefaultBarber(
  parseBusinessConfig({
    businessId: 'synthetic-business',
    nombre: 'Barbería de prueba',
    zonaHoraria: 'America/Bogota',
    whatsappNumero: '+573000000000',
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
  }),
);
const DIRECTORY = [
  {
    business: BUSINESS,
    routingCode: 'TEST-LOCAL',
    city: 'Bogotá',
    active: true,
  },
];

class MemoryLastBusinessMemory implements LastBusinessMemoryPort {
  readonly records = new Map<
    string,
    ReturnType<typeof rememberConfirmedBusiness>
  >();
  readonly savedBusinessIds: string[] = [];

  async get(customerKey: string, now: Date) {
    const record = this.records.get(customerKey);
    return record && record.expiresAt > now ? record : undefined;
  }

  async saveConfirmed(
    customerKey: string,
    businessId: string,
    confirmedAt: Date,
  ): Promise<void> {
    this.records.set(
      customerKey,
      rememberConfirmedBusiness(businessId, confirmedAt),
    );
    this.savedBusinessIds.push(businessId);
  }
}

const makeMessage = (
  id: string,
  body: string,
  minuteOffset = 0,
): NormalizedTextMessage => ({
  messageId: id,
  senderId: 'synthetic-sender',
  receivedAt: new Date(NOW.getTime() + minuteOffset * 60_000),
  body,
});

const makeProcessor = (lastBusinessMemory: MemoryLastBusinessMemory) => {
  const reservations = new MemoryReservationRepository();
  const coordinator = new ConversationCoordinator(
    new MemoryConversationStore(),
    {
      now: () => NOW,
      idFactory: () => 'synthetic-conversation',
      reservations,
      calendar: new MemoryReservationCalendar(),
    },
  );
  return {
    processor: new IntermediaryMessageProcessor(
      DIRECTORY,
      coordinator,
      lastBusinessMemory,
    ),
    reservations,
  };
};

const expectConversation = async (
  processor: IntermediaryMessageProcessor,
  message: NormalizedTextMessage,
) => {
  const outcome = await processor.handle(message, CUSTOMER_KEY);
  if (outcome.kind !== 'conversation') {
    throw new Error('Expected the message to reach the conversation core');
  }
  return outcome;
};

describe('Intermediary synthetic processor', () => {
  it('routes a parsed webhook fixture into the correct conversation', async () => {
    const payload = {
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                messages: [
                  {
                    from: 'synthetic-sender',
                    id: 'wamid.synthetic-route',
                    timestamp: String(Math.floor(NOW.getTime() / 1000)),
                    type: 'text',
                    text: {
                      body: 'Quiero un corte mañana [local:TEST-LOCAL]',
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const normalized = parseWebhookEvents(payload).textMessages[0];
    if (!normalized) throw new Error('Expected a parsed synthetic webhook');
    const memory = new MemoryLastBusinessMemory();
    const { processor } = makeProcessor(memory);

    const outcome = await expectConversation(processor, normalized);

    expect(outcome.businessId).toBe('synthetic-business');
    expect(outcome.turn.conversation.state).toBe('collecting-time');
    expect(outcome.turn.conversation.messages.at(-1)?.text).not.toContain(
      '[local:',
    );
    expect(memory.savedBusinessIds).toEqual([]);
  });

  it('resolves a local before the core and saves memory only after confirmation', async () => {
    const memory = new MemoryLastBusinessMemory();
    const { processor, reservations } = makeProcessor(memory);

    const initial = await expectConversation(
      processor,
      makeMessage(
        'message-1',
        'Quiero un corte mañana a las 3 pm, me llamo Ana [local:TEST-LOCAL]',
      ),
    );
    expect(initial.businessId).toBe('synthetic-business');
    expect(initial.turn.conversation.state).toBe('awaiting-confirmation');
    expect(initial.lastBusinessMemory).toEqual({ status: 'not-updated' });
    expect(memory.savedBusinessIds).toEqual([]);
    expect(initial.turn.conversation.messages.at(-1)?.text).not.toContain(
      '[local:',
    );

    const firstConfirmation = await expectConversation(
      processor,
      makeMessage('message-2', 'sí, confirmar [local:TEST-LOCAL]', 1),
    );
    expect(firstConfirmation.turn.conversation.state).toBe(
      'awaiting-final-confirmation',
    );
    expect(firstConfirmation.lastBusinessMemory).toEqual({
      status: 'not-updated',
    });

    const finalConfirmation = await expectConversation(
      processor,
      makeMessage('message-3', 'sí, confirmar [local:TEST-LOCAL]', 2),
    );
    expect(finalConfirmation.turn.conversation.state).toBe(
      'awaiting-acknowledgment',
    );
    expect(finalConfirmation.lastBusinessMemory).toEqual({ status: 'saved' });
    expect(memory.savedBusinessIds).toEqual(['synthetic-business']);
    await expect(
      reservations.listConfirmedByContact(
        'synthetic-business',
        'synthetic-sender',
        NOW,
      ),
    ).resolves.toHaveLength(1);
  });

  it('returns a local confirmation choice without routing an unconfirmed memory to core', async () => {
    const memory = new MemoryLastBusinessMemory();
    memory.records.set(
      CUSTOMER_KEY,
      rememberConfirmedBusiness(
        'synthetic-business',
        new Date(NOW.getTime() - 24 * 60 * 60 * 1000),
      ),
    );
    const coordinator = {
      async handleMessage() {
        throw new Error('A remembered local must not be auto-selected');
      },
    };
    const processor = new IntermediaryMessageProcessor(
      DIRECTORY,
      coordinator,
      memory,
    );

    const outcome = await processor.handle(
      makeMessage('message-no-local', 'Quiero agendar'),
      CUSTOMER_KEY,
    );

    expect(outcome).toEqual({
      kind: 'local-selection-required',
      resolution: {
        kind: 'confirmation-required',
        business: BUSINESS,
        source: 'remembered',
      },
    });
  });

  it('does not ask D1 or route to core when the local selection is ambiguous', async () => {
    const memory = new MemoryLastBusinessMemory();
    const coordinator = {
      async handleMessage() {
        throw new Error('An ambiguous local must not reach the core');
      },
    };
    const processor = new IntermediaryMessageProcessor(
      [
        ...DIRECTORY,
        {
          business: parseBusinessConfig({
            businessId: 'second-business',
            nombre: 'Barbería de prueba',
            zonaHoraria: 'America/Bogota',
            whatsappNumero: '+573000000000',
            calendarId: 'second-calendar',
            servicios: [
              {
                id: 'second-service',
                nombre: 'Corte',
                precio: 0,
                duracionMinutos: 30,
                activo: true,
              },
            ],
            horariosAtencion: {
              monday: [{ abreA: '08:00', cierraA: '18:00' }],
            },
          }),
          routingCode: 'SECOND-LOCAL',
          city: 'Medellín',
          active: true,
        },
      ],
      coordinator,
      memory,
    );

    const outcome = await processor.handle(
      makeMessage('message-ambiguous', 'Quiero reservar en Barbería de prueba'),
      CUSTOMER_KEY,
    );

    expect(outcome.kind).toBe('local-selection-required');
    expect(memory.records.size).toBe(0);
  });
});
