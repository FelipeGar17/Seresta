import { describe, expect, it, vi } from 'vitest';
import { parseBusinessConfig } from '../../packages/core/src/config/load-config.js';
import { ConversationCoordinator } from '../../packages/core/src/conversation/coordinator.js';
import { MemoryConversationStore } from '../../packages/core/src/conversation/memory-store.js';
import { MemoryReservationCalendar } from '../../packages/core/src/reservations/memory-reservation-calendar.js';
import { MemoryReservationRepository } from '../../packages/core/src/reservations/memory-reservation-repository.js';
import { rememberConfirmedBusiness } from '../../apps/intermediario/src/business-resolver.js';
import type { BusinessDirectoryPort } from '../../apps/intermediario/src/business-directory-store.js';
import {
  IntermediaryMessageProcessor,
  type LastBusinessMemoryPort,
} from '../../apps/intermediario/src/intermediary-processor.js';
import {
  BUSINESS_SELECTION_TTL_MS,
  type BusinessSelectionRecord,
  type BusinessSelectionState,
  type BusinessSelectionStorePort,
} from '../../apps/intermediario/src/business-selection-store.js';
import { parseWebhookEvents } from '../../apps/intermediario/src/webhook-events.js';
import type { NormalizedTextMessage } from '../../apps/intermediario/src/webhook-events.js';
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

const makeDirectoryPort = (
  businesses: typeof DIRECTORY,
): BusinessDirectoryPort => ({
  async listActive() {
    return businesses;
  },
  async findActiveByRoutingCode(routingCode) {
    return businesses.find(
      (entry) =>
        entry.active &&
        entry.routingCode.toUpperCase() === routingCode.toUpperCase(),
    );
  },
});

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

class MemoryBusinessSelectionStore implements BusinessSelectionStorePort {
  readonly records = new Map<string, BusinessSelectionRecord>();

  async get(customerKey: string, now: Date) {
    const record = this.records.get(customerKey);
    return record && record.expiresAt > now ? record : undefined;
  }

  async save(
    customerKey: string,
    state: BusinessSelectionState,
    now: Date,
  ): Promise<void> {
    this.records.set(customerKey, {
      state,
      expiresAt: new Date(now.getTime() + BUSINESS_SELECTION_TTL_MS),
    });
  }

  async delete(customerKey: string): Promise<void> {
    this.records.delete(customerKey);
  }

  async deleteExpired(now: Date): Promise<number> {
    let deleted = 0;
    for (const [customerKey, record] of this.records) {
      if (record.expiresAt <= now) {
        this.records.delete(customerKey);
        deleted += 1;
      }
    }
    return deleted;
  }
}

const makeMessage = (
  id: string,
  body: string,
  minuteOffset = 0,
): NormalizedTextMessage => ({
  messageId: id,
  senderId: 'synthetic-sender',
  senderKind: 'phone',
  receivedAt: new Date(NOW.getTime() + minuteOffset * 60_000),
  body,
});

const makeProcessor = (lastBusinessMemory: MemoryLastBusinessMemory) => {
  const reservations = new MemoryReservationRepository();
  const selections = new MemoryBusinessSelectionStore();
  const coordinator = new ConversationCoordinator(
    new MemoryConversationStore(),
    {
      now: () => NOW,
      idFactory: () => 'synthetic-conversation',
      reservations,
      calendar: new MemoryReservationCalendar(),
    },
  );
  const directory = makeDirectoryPort(DIRECTORY);
  return {
    processor: new IntermediaryMessageProcessor(
      directory,
      coordinator,
      lastBusinessMemory,
      selections,
    ),
    reservations,
    selections,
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
                    from: '15551112222',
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

  it('uses the indexed routing-code lookup for a generic link message', async () => {
    const lookup = vi.fn(async () => DIRECTORY[0]);
    const directory: BusinessDirectoryPort = {
      async listActive() {
        throw new Error('A generic link must not scan active businesses');
      },
      findActiveByRoutingCode: lookup,
    };
    const memory = new MemoryLastBusinessMemory();
    const { reservations } = makeProcessor(memory);
    const processor = new IntermediaryMessageProcessor(
      directory,
      new ConversationCoordinator(new MemoryConversationStore(), {
        now: () => NOW,
        idFactory: () => 'indexed-route-conversation',
        reservations,
        calendar: new MemoryReservationCalendar(),
      }),
      memory,
      new MemoryBusinessSelectionStore(),
    );

    const outcome = await expectConversation(
      processor,
      makeMessage(
        'message-indexed-route',
        'Hola, quiero agendar una cita [local:TEST-LOCAL]',
      ),
    );

    expect(lookup).toHaveBeenCalledWith('TEST-LOCAL');
    expect(outcome.businessId).toBe('synthetic-business');
  });

  it('keeps conflict checks when a routed message also names another local', async () => {
    const secondBusiness = {
      ...BUSINESS,
      businessId: 'second-business',
      googleCalendarId: 'second-calendar',
    };
    const businesses = [
      { ...DIRECTORY[0]!, city: 'Medellín' },
      {
        business: secondBusiness,
        routingCode: 'SECOND-LOCAL',
        city: 'Bogotá',
        active: true,
      },
    ];
    const lookup = vi.fn(async () => businesses[0]);
    const listActive = vi.fn(async () => businesses);
    const processor = new IntermediaryMessageProcessor(
      { listActive, findActiveByRoutingCode: lookup },
      {
        async handleMessage() {
          throw new Error('Conflicting local choices must not reach the core');
        },
      },
      new MemoryLastBusinessMemory(),
      new MemoryBusinessSelectionStore(),
    );

    const outcome = await processor.handle(
      makeMessage(
        'message-conflicting-route',
        'Quiero reservar en Barbería de prueba de Bogotá [local:TEST-LOCAL]',
      ),
      CUSTOMER_KEY,
    );

    expect(outcome).toMatchObject({
      kind: 'selection-required',
      text: expect.stringContaining('indican locales distintos'),
    });
    expect(listActive).toHaveBeenCalledOnce();
    expect(lookup).not.toHaveBeenCalled();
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
      makeDirectoryPort(DIRECTORY),
      coordinator,
      memory,
      new MemoryBusinessSelectionStore(),
    );

    const outcome = await processor.handle(
      makeMessage('message-no-local', 'Quiero agendar'),
      CUSTOMER_KEY,
    );

    expect(outcome).toMatchObject({
      kind: 'selection-required',
      text: '¿Quieres continuar con Barbería de prueba, en Bogotá? Responde “sí” o “no”.',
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
    const businesses = [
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
    ];
    const processor = new IntermediaryMessageProcessor(
      makeDirectoryPort(businesses),
      coordinator,
      memory,
      new MemoryBusinessSelectionStore(),
    );

    const outcome = await processor.handle(
      makeMessage('message-ambiguous', 'Quiero reservar en Barbería de prueba'),
      CUSTOMER_KEY,
    );

    expect(outcome.kind).toBe('selection-required');
    expect(memory.records.size).toBe(0);
  });

  it('resolves a duplicate local name by city, then requires explicit confirmation', async () => {
    const memory = new MemoryLastBusinessMemory();
    const reservations = new MemoryReservationRepository();
    const selections = new MemoryBusinessSelectionStore();
    const businesses = [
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
    ];
    const coordinator = new ConversationCoordinator(
      new MemoryConversationStore(),
      {
        now: () => NOW,
        idFactory: () => 'synthetic-conversation',
        reservations,
        calendar: new MemoryReservationCalendar(),
      },
    );
    const processor = new IntermediaryMessageProcessor(
      makeDirectoryPort(businesses),
      coordinator,
      memory,
      selections,
    );

    const choices = await processor.handle(
      makeMessage('message-ambiguous', 'Quiero agendar en Barbería de prueba'),
      CUSTOMER_KEY,
    );
    expect(choices.kind).toBe('selection-required');
    if (choices.kind !== 'selection-required') {
      throw new Error('Expected city selection prompt');
    }
    expect(choices.text).toContain('Bogotá, Medellín');
    expect(selections.records.get(CUSTOMER_KEY)?.state).toEqual({
      kind: 'choose-city',
      businessIds: ['synthetic-business', 'second-business'],
    });

    const city = await processor.handle(
      makeMessage('message-city', 'Medellín', 1),
      CUSTOMER_KEY,
    );
    expect(city.kind).toBe('selection-required');
    if (city.kind !== 'selection-required') {
      throw new Error('Expected local confirmation prompt');
    }
    expect(city.text).toContain('Barbería de prueba, en Medellín');
    expect(selections.records.get(CUSTOMER_KEY)?.state).toEqual({
      kind: 'confirm',
      businessId: 'second-business',
    });

    const confirmation = await processor.handle(
      makeMessage('message-confirm', 'sí', 2),
      CUSTOMER_KEY,
    );
    expect(confirmation.kind).toBe('selection-required');
    expect(selections.records.get(CUSTOMER_KEY)?.state).toEqual({
      kind: 'active',
      businessId: 'second-business',
    });

    const request = await processor.handle(
      makeMessage('message-request', 'Quiero consultar servicios', 3),
      CUSTOMER_KEY,
    );
    expect(request.kind).toBe('conversation');
    if (request.kind !== 'conversation') {
      throw new Error('Expected confirmed local to route into conversation');
    }
    expect(request.businessId).toBe('second-business');
    expect(request.turn.conversation.businessId).toBe('second-business');
  });

  it('does not route after a customer declines a local confirmation', async () => {
    const memory = new MemoryLastBusinessMemory();
    memory.records.set(
      CUSTOMER_KEY,
      rememberConfirmedBusiness('synthetic-business', NOW),
    );
    const { processor, selections } = makeProcessor(memory);

    const prompt = await processor.handle(
      makeMessage('message-no-local', 'Quiero agendar'),
      CUSTOMER_KEY,
    );
    expect(prompt.kind).toBe('selection-required');
    await processor.handle(
      makeMessage('message-decline', 'no', 1),
      CUSTOMER_KEY,
    );
    expect(selections.records.has(CUSTOMER_KEY)).toBe(false);
    expect(memory.savedBusinessIds).toEqual([]);
  });
});
