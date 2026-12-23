import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseBusinessConfig } from '../../packages/core/src/config/load-config.js';
import { ConversationCoordinator } from '../../packages/core/src/conversation/coordinator.js';
import { MemoryConversationStore } from '../../packages/core/src/conversation/memory-store.js';
import { MemoryReservationCalendar } from '../../packages/core/src/reservations/memory-reservation-calendar.js';
import { MemoryReservationRepository } from '../../packages/core/src/reservations/memory-reservation-repository.js';
import {
  D1BusinessDirectoryStore,
  type BusinessConfigCodec,
} from '../../apps/intermediario/src/business-directory-store.js';
import { createIntermediaryEngine } from '../../apps/intermediario/src/engine/intermediary-engine.js';
import {
  IntermediaryMessageProcessor,
  type LastBusinessMemoryPort,
} from '../../apps/intermediario/src/intermediary-processor.js';
import {
  D1BusinessSelectionStore,
  type BusinessSelectionState,
} from '../../apps/intermediario/src/business-selection-store.js';
import { createCustomerLookupKey } from '../../apps/intermediario/src/last-business-store.js';
import { runSyntheticWebhookPipeline } from '../../apps/intermediario/src/synthetic-webhook-pipeline.js';
import worker, { type Env } from '../../apps/intermediario/src/index.js';
import type {
  D1Database,
  D1PreparedStatement,
  D1Result,
} from '../../apps/intermediario/src/index.js';

const migrationPaths = [
  '../../apps/intermediario/migrations-webhook-staging/0001_webhook_messages.sql',
  '../../apps/intermediario/migrations-webhook-staging/0002_last_business_memory.sql',
  '../../apps/intermediario/migrations-webhook-staging/0003_business_directory_and_selection.sql',
  '../../apps/intermediario/migrations-webhook-staging/0004_live_booking_engine.sql',
];

const openDatabases: Database.Database[] = [];

const createD1Database = (): { native: Database.Database; d1: D1Database } => {
  const native = new Database(':memory:');
  openDatabases.push(native);
  for (const migrationPath of migrationPaths) {
    native.exec(readFileSync(new URL(migrationPath, import.meta.url), 'utf8'));
  }

  const d1: D1Database = {
    prepare(query: string) {
      const statement = native.prepare(query);
      let values: (string | number | null)[] = [];
      const prepared: D1PreparedStatement = {
        bind(...boundValues) {
          values = boundValues;
          return prepared;
        },
        async first<T>() {
          return (statement.get(...values) as T | undefined) ?? null;
        },
        async all<T>() {
          return { success: true, results: statement.all(...values) as T[] };
        },
        async run(): Promise<D1Result> {
          const result = statement.run(...values);
          return { success: true, meta: { changes: Number(result.changes) } };
        },
      };
      return prepared;
    },
  };
  return { native, d1 };
};

const makeBusiness = (
  businessId: string,
  name: string,
  serviceName = 'Corte',
) =>
  parseBusinessConfig({
    businessId,
    nombre: name,
    zonaHoraria: 'America/Bogota',
    whatsappNumero: '+573000000000',
    calendarId: `calendar-${businessId}`,
    servicios: [
      {
        id: `service-${businessId}`,
        nombre: serviceName,
        precio: 0,
        duracionMinutos: 30,
        activo: true,
      },
    ],
    horariosAtencion: {
      monday: [{ abreA: '08:00', cierraA: '18:00' }],
    },
  });

const createBusinessCodec = (
  businesses: ReturnType<typeof makeBusiness>[],
): BusinessConfigCodec => {
  const byId = new Map(businesses.map((business) => [business.businessId, business]));
  return {
    serialize: (business) => JSON.stringify(business),
    parse(serialized) {
      const value: unknown = JSON.parse(serialized);
      if (typeof value !== 'object' || value === null || !('businessId' in value)) {
        throw new Error('Stored config has no business ID');
      }
      const businessId = value.businessId;
      if (typeof businessId !== 'string') {
        throw new Error('Stored config business ID is invalid');
      }
      const business = byId.get(businessId);
      if (!business || JSON.stringify(business) !== serialized) {
        throw new Error('Stored config does not match a validated fixture');
      }
      return business;
    },
  };
};

class MemoryLastBusinessMemory implements LastBusinessMemoryPort {
  async get() {
    return undefined;
  }

  async saveConfirmed(
    _customerKey: string,
    _businessId: string,
    _confirmedAt: Date,
  ): Promise<void> {}
}

const makeWebhookPayload = (messageId: string, body: string, minute: number) => ({
  object: 'whatsapp_business_account',
  entry: [
    {
      changes: [
        {
          field: 'messages',
          value: {
            metadata: { phone_number_id: 'synthetic-phone-number' },
            messages: [
              {
                from: '15551112222',
                id: messageId,
                timestamp: String(
                  Math.floor(
                    new Date(Date.UTC(2026, 11, 7, 15, minute)).getTime() /
                      1000,
                  ),
                ),
                type: 'text',
                text: { body },
              },
            ],
          },
        },
      ],
    },
  ],
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const database of openDatabases.splice(0)) database.close();
});

describe('D1 business routing stores', () => {
  it('keeps conversations for one WhatsApp contact isolated by business context', async () => {
    const businessOne = makeBusiness(
      'business-one',
      'Barbería Norte',
      'Corte clásico',
    );
    const businessTwo = makeBusiness(
      'business-two',
      'Barbería Sur',
      'Arreglo de barba',
    );
    const conversations = new MemoryConversationStore();
    let conversationId = 0;
    const coordinator = new ConversationCoordinator(conversations, {
      now: () => new Date('2026-12-07T15:00:00.000Z'),
      idFactory: () => `conversation-${++conversationId}`,
    });

    const first = await coordinator.handleMessage({
      business: businessOne,
      contactId: 'same-contact',
      whatsappId: 'same-whatsapp-sender',
      messageId: 'message-business-one',
      receivedAt: new Date('2026-12-07T15:00:00.000Z'),
      message: 'Quiero reservar un corte clásico',
    });
    const second = await coordinator.handleMessage({
      business: businessTwo,
      contactId: 'same-contact',
      whatsappId: 'same-whatsapp-sender',
      messageId: 'message-business-two',
      receivedAt: new Date('2026-12-07T15:01:00.000Z'),
      message: 'Quiero reservar un arreglo de barba',
    });

    expect(first.conversation).toMatchObject({
      id: 'conversation-1',
      businessId: 'business-one',
      contactId: 'same-contact',
      data: { serviceId: 'service-business-one' },
    });
    expect(second.conversation).toMatchObject({
      id: 'conversation-2',
      businessId: 'business-two',
      contactId: 'same-contact',
      data: { serviceId: 'service-business-two' },
    });
    await expect(
      conversations.get('conversation-1'),
    ).resolves.toMatchObject({ id: 'conversation-1' });
    await expect(conversations.get('conversation-2')).resolves.toMatchObject({
      id: 'conversation-2',
    });
  });

  it('persists validated directory entries and only lists active businesses', async () => {
    const { native, d1 } = createD1Database();
    const businesses = [
      makeBusiness('business-one', 'Barbería Norte'),
      makeBusiness('business-two', 'Barbería Sur'),
    ];
    const store = new D1BusinessDirectoryStore(
      d1,
      createBusinessCodec(businesses),
    );

    await store.save({
      business: businesses[0]!,
      routingCode: 'NORTH-1',
      city: 'Medellín',
      active: true,
    });
    await store.save({
      business: businesses[1]!,
      routingCode: 'SOUTH-2',
      city: 'Bogotá',
      active: false,
    });

    await expect(store.listActive()).resolves.toEqual([
      {
        business: businesses[0],
        routingCode: 'NORTH-1',
        city: 'Medellín',
        active: true,
      },
    ]);
    await expect(store.findActiveByRoutingCode('NORTH-1')).resolves.toEqual({
      business: businesses[0],
      routingCode: 'NORTH-1',
      city: 'Medellín',
      active: true,
    });
    await expect(store.findActiveByRoutingCode('north-1')).resolves.toEqual({
      business: businesses[0],
      routingCode: 'NORTH-1',
      city: 'Medellín',
      active: true,
    });
    await expect(store.findActiveByRoutingCode('SOUTH-2')).resolves.toBeUndefined();
    const lookupPlan = native
      .prepare(
        'EXPLAIN QUERY PLAN SELECT business_id FROM business_directory WHERE routing_code = ? AND active = 1 LIMIT 1',
      )
      .all('NORTH-1') as Array<{ detail: string }>;
    expect(
      lookupPlan.some(({ detail }) =>
        /SEARCH business_directory USING .*INDEX.*routing_code/iu.test(detail),
      ),
    ).toBe(true);
    const stored = native
      .prepare('SELECT config_json FROM business_directory WHERE business_id = ?')
      .get('business-one') as { config_json: string };
    expect(JSON.parse(stored.config_json)).toEqual(businesses[0]);
  });

  it('rejects a stored config that does not match its directory identity', async () => {
    const { native, d1 } = createD1Database();
    const business = makeBusiness('business-one', 'Barbería Norte');
    const store = new D1BusinessDirectoryStore(
      d1,
      createBusinessCodec([business]),
    );
    await store.save({
      business,
      routingCode: 'NORTH-1',
      city: 'Medellín',
      active: true,
    });
    native
      .prepare(
        'UPDATE business_directory SET config_json = ? WHERE business_id = ?',
      )
      .run(JSON.stringify({ businessId: 'other-business' }), 'business-one');

    await expect(store.listActive()).rejects.toThrow(
      /invalid stored configuration/i,
    );
  });

  it('stores only pseudonymous selection state and expires it after ten minutes', async () => {
    const { native, d1 } = createD1Database();
    const store = new D1BusinessSelectionStore(d1);
    const customerKey = `v1_${'a'.repeat(64)}`;
    const state: BusinessSelectionState = {
      kind: 'choose-city',
      businessIds: ['business-one', 'business-two'],
    };
    const now = new Date('2026-12-07T15:00:00.000Z');

    await store.save(customerKey, state, now);
    await expect(store.get(customerKey, now)).resolves.toEqual({
      state,
      expiresAt: new Date(now.getTime() + 10 * 60_000),
    });

    const stored = native
      .prepare(
        'SELECT customer_key, state_json FROM business_selection_by_customer',
      )
      .get() as { customer_key: string; state_json: string };
    expect(stored.customer_key).toBe(customerKey);
    expect(stored.state_json).toBe(JSON.stringify(state));
    expect(stored.state_json).not.toContain('synthetic-sender');
    expect(
      await store.get(customerKey, new Date(now.getTime() + 10 * 60_000)),
    ).toBeUndefined();
    await expect(
      store.deleteExpired(new Date(now.getTime() + 10 * 60_000)),
    ).resolves.toBe(1);
    expect(
      native
        .prepare('SELECT COUNT(*) AS count FROM business_selection_by_customer')
        .get(),
    ).toEqual({ count: 0 });
  });

  it('uses the D1 directory and selection state to route only after confirmation', async () => {
    const { d1 } = createD1Database();
    const businesses = [
      makeBusiness('business-one', 'Barbería Central'),
      makeBusiness('business-two', 'Barbería Central'),
    ];
    const directory = new D1BusinessDirectoryStore(
      d1,
      createBusinessCodec(businesses),
    );
    const selections = new D1BusinessSelectionStore(d1);
    await directory.save({
      business: businesses[0]!,
      routingCode: 'NORTH-1',
      city: 'Medellín',
      active: true,
    });
    await directory.save({
      business: businesses[1]!,
      routingCode: 'SOUTH-2',
      city: 'Bogotá',
      active: true,
    });
    const coordinator = new ConversationCoordinator(
      new MemoryConversationStore(),
      {
        now: () => new Date('2026-12-07T15:00:00.000Z'),
        idFactory: () => 'synthetic-conversation',
        reservations: new MemoryReservationRepository(),
        calendar: new MemoryReservationCalendar(),
      },
    );
    const processor = new IntermediaryMessageProcessor(
      directory,
      coordinator,
      new MemoryLastBusinessMemory(),
      selections,
    );
    const customerLookupSecret =
      'synthetic-key-secret-with-at-least-thirty-two-bytes';
    const customerKey = await createCustomerLookupKey(
      '15551112222',
      customerLookupSecret,
    );

    const ambiguous = await runSyntheticWebhookPipeline(
      makeWebhookPayload(
        'synthetic-message-1',
        'Quiero agendar en Barbería Central',
        0,
      ),
      processor,
      customerLookupSecret,
    );
    expect(ambiguous.replies).toHaveLength(1);
    expect(ambiguous.replies[0]?.outcome).toBe('selection-required');
    expect(ambiguous.replies[0]?.text).toContain('Bogotá, Medellín');
    expect(
      (await selections.get(customerKey, new Date('2026-12-07T15:00:00Z')))
        ?.state,
    ).toEqual({
      kind: 'choose-city',
      businessIds: ['business-two', 'business-one'],
    });

    const city = await runSyntheticWebhookPipeline(
      makeWebhookPayload('synthetic-message-2', 'Bogotá', 1),
      processor,
      customerLookupSecret,
    );
    expect(city.replies[0]?.outcome).toBe('selection-required');
    expect(city.replies[0]?.text).toContain('Barbería Central, en Bogotá');
    expect(
      (await selections.get(customerKey, new Date('2026-12-07T15:01:00Z')))
        ?.state,
    ).toEqual({ kind: 'confirm', businessId: 'business-two' });

    const confirmation = await runSyntheticWebhookPipeline(
      makeWebhookPayload('synthetic-message-3', 'sí', 2),
      processor,
      customerLookupSecret,
    );
    expect(confirmation.replies[0]?.outcome).toBe('selection-required');
    expect(confirmation.replies[0]?.text).toContain('Local confirmado');
    expect(
      (await selections.get(customerKey, new Date('2026-12-07T15:02:00Z')))
        ?.state,
    ).toEqual({ kind: 'active', businessId: 'business-two' });

    const routed = await runSyntheticWebhookPipeline(
      makeWebhookPayload('synthetic-message-4', 'consultar servicios', 3),
      processor,
      customerLookupSecret,
    );
    expect(routed.replies[0]?.outcome).toBe('conversation');
    expect(routed.replies[0]?.businessId).toBe('business-two');
    expect(routed.replies[0]?.text).toMatch(/servicios/i);

    const savedSelection = await d1
      .prepare(
        'SELECT customer_key, state_json FROM business_selection_by_customer WHERE customer_key = ?',
      )
      .bind(customerKey)
      .first<{ customer_key: string; state_json: string }>();
    expect(savedSelection?.customer_key).toBe(customerKey);
    expect(savedSelection?.state_json).not.toContain('synthetic-sender');
    expect(savedSelection?.state_json).not.toContain('consultar servicios');
  });

  it('keeps concurrent conversations from the same contact isolated by business', async () => {
    const { d1 } = createD1Database();
    const rawConfigs = [
      {
        businessId: 'business-one',
        nombre: 'Barbería Central',
        zonaHoraria: 'America/Bogota',
        whatsappNumero: '+573000000000',
        calendarId: 'calendar-business-one',
        servicios: [
          {
            id: 'service-business-one',
            nombre: 'Corte norte',
            precio: 0,
            duracionMinutos: 30,
            activo: true,
          },
        ],
        horariosAtencion: {
          monday: [{ abreA: '08:00', cierraA: '18:00' }],
        },
      },
      {
        businessId: 'business-two',
        nombre: 'Barbería Central',
        zonaHoraria: 'America/Bogota',
        whatsappNumero: '+573000000000',
        calendarId: 'calendar-business-two',
        servicios: [
          {
            id: 'service-business-two',
            nombre: 'Corte sur',
            precio: 0,
            duracionMinutos: 30,
            activo: true,
          },
        ],
        horariosAtencion: {
          monday: [{ abreA: '08:00', cierraA: '18:00' }],
        },
      },
    ];
    const businesses = rawConfigs.map((config) => parseBusinessConfig(config));
    const codec: BusinessConfigCodec = {
      serialize(business) {
        const rawConfig = rawConfigs.find(
          (config) => config.businessId === business.businessId,
        );
        if (!rawConfig) throw new Error('Unknown business fixture');
        return JSON.stringify(rawConfig);
      },
      parse(serialized) {
        const value: unknown = JSON.parse(serialized);
        return parseBusinessConfig(value);
      },
    };
    const directory = new D1BusinessDirectoryStore(
      d1,
      codec,
    );
    await directory.save({
      business: businesses[0]!,
      routingCode: 'NORTH-1',
      city: 'Medellín',
      active: true,
    });
    await directory.save({
      business: businesses[1]!,
      routingCode: 'SOUTH-2',
      city: 'Bogotá',
      active: true,
    });
    const engine = createIntermediaryEngine({
      database: d1,
      calendar: new MemoryReservationCalendar(),
      customerLookupSecret:
        'synthetic-key-secret-with-at-least-thirty-two-bytes',
    });
    const receivedAt = new Date('2026-12-07T15:00:00.000Z');

    const outcomes = await Promise.all([
      engine.handle({
        messageId: 'message-north',
        senderId: '15551112222',
        senderKind: 'phone',
        phoneNumber: '15551112222',
        receivedAt,
        body: 'Hola, quiero agendar una cita [local:NORTH-1]',
      }),
      engine.handle({
        messageId: 'message-south',
        senderId: '15551112222',
        senderKind: 'phone',
        phoneNumber: '15551112222',
        receivedAt,
        body: 'Hola, quiero agendar una cita [local:SOUTH-2]',
      }),
    ]);

    expect(outcomes.map((outcome) =>
      outcome.kind === 'conversation' ? outcome.businessId : undefined,
    )).toEqual(['business-one', 'business-two']);
    const conversations = await d1
      .prepare(
        'SELECT business_id, contact_id FROM conversations ORDER BY business_id',
      )
      .all<{ business_id: string; contact_id: string }>();
    expect(conversations.results).toEqual([
      { business_id: 'business-one', contact_id: '15551112222' },
      { business_id: 'business-two', contact_id: '15551112222' },
    ]);
  });

  it('routes a staging webhook through the multi-business engine when enabled', async () => {
    const { d1 } = createD1Database();
    const rawConfig = {
      businessId: 'business-one',
      nombre: 'Barbería Central',
      zonaHoraria: 'America/Bogota',
      whatsappNumero: '+573000000000',
      calendarId: 'calendar-business-one',
      servicios: [
        {
          id: 'service-business-one',
          nombre: 'Corte',
          precio: 0,
          duracionMinutos: 30,
          activo: true,
        },
      ],
      horariosAtencion: {
        monday: [{ abreA: '08:00', cierraA: '18:00' }],
      },
    };
    const business = parseBusinessConfig(rawConfig);
    const directory = new D1BusinessDirectoryStore(d1, {
      serialize: () => JSON.stringify(rawConfig),
      parse(serialized) {
        return parseBusinessConfig(JSON.parse(serialized));
      },
    });
    await directory.save({
      business,
      routingCode: 'NORTH-1',
      city: 'Medellín',
      active: true,
    });
    const sentRequests: Array<{ url: string; body: string }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        sentRequests.push({
          url: String(input),
          body: String(init?.body),
        });
        return new Response('{}', { status: 200 });
      }),
    );
    const env: Env = {
      DB: d1,
      META_WEBHOOK_VERIFY_TOKEN: 'synthetic-verify-token',
      META_APP_SECRET: 'synthetic-app-secret',
      TEST_SENDER_ID: '15551112222',
      WHATSAPP_PHONE_NUMBER_ID: 'synthetic-phone-number',
      WHATSAPP_ACCESS_TOKEN: 'synthetic-access-token',
      WHATSAPP_GRAPH_API_VERSION: 'v25.0',
      GOOGLE_OAUTH_CLIENT_ID: 'synthetic-google-client',
      GOOGLE_OAUTH_CLIENT_SECRET: 'synthetic-google-secret',
      GOOGLE_REFRESH_TOKEN: 'synthetic-refresh-token',
      CUSTOMER_LOOKUP_HMAC_SECRET:
        'synthetic-key-secret-with-at-least-thirty-two-bytes',
    };
    const body = JSON.stringify(
      makeWebhookPayload(
        'wamid.multi-business-webhook',
        'Hola [local:NORTH-1]',
        0,
      ),
    );
    const signature = createHmac('sha256', env.META_APP_SECRET)
      .update(body)
      .digest('hex');
    const request = new Request('https://seresta.example/webhook', {
      method: 'POST',
      headers: { 'x-hub-signature-256': `sha256=${signature}` },
      body,
    });
    const pendingTasks: Promise<unknown>[] = [];
    const response = await worker.fetch(request, env, {
      waitUntil(promise) {
        pendingTasks.push(promise);
      },
    });
    await Promise.all(pendingTasks);

    expect(response.status).toBe(200);
    expect(sentRequests).toHaveLength(1);
    expect(sentRequests[0]?.url).toContain('/synthetic-phone-number/messages');
    expect(JSON.parse(sentRequests[0]?.body ?? '{}')).toMatchObject({
      to: '15551112222',
      text: { body: expect.stringMatching(/iniciar una reserva/i) },
    });
    const conversations = await d1
      .prepare('SELECT business_id FROM conversations')
      .all<{ business_id: string }>();
    expect(conversations.results).toEqual([{ business_id: 'business-one' }]);
  });
});
