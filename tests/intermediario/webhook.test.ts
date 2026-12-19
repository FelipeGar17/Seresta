import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, {
  type D1Database,
  type Env,
} from '../../apps/intermediario/src/index.js';
import { MAX_WEBHOOK_BODY_BYTES } from '../../apps/intermediario/src/webhook-policy.js';
import {
  matchesTestSender,
  parseWebhookEvents,
  toIncomingConversationMessage,
} from '../../apps/intermediario/src/webhook-events.js';
import {
  resolveBusiness,
  type BusinessDirectoryEntry,
} from '../../apps/intermediario/src/business-resolver.js';
import { parseBusinessConfig } from '../../packages/core/src/config/load-config.js';
import { ConversationCoordinator } from '../../packages/core/src/conversation/coordinator.js';
import { MemoryConversationStore } from '../../packages/core/src/conversation/memory-store.js';

const VERIFY_TOKEN = 'local-test-verify-token';
const APP_SECRET = 'local-test-app-secret';
const syntheticBusiness = parseBusinessConfig({
  businessId: 'synthetic-business',
  nombre: 'Barbería de prueba',
  zonaHoraria: 'America/Bogota',
  whatsappNumero: '+573000000000',
  calendarId: 'synthetic-calendar',
  servicios: [
    {
      id: 'synthetic-service',
      nombre: 'Corte de prueba',
      precio: 0,
      duracionMinutos: 30,
      activo: true,
    },
  ],
  horariosAtencion: {
    monday: [{ abreA: '08:00', cierraA: '18:00' }],
  },
});

const makeDatabase = () => {
  const messages = new Set<string>();
  const receivedAt = new Map<string, string>();
  const database: D1Database = {
    prepare(query: string) {
      if (
        !query.startsWith('INSERT OR IGNORE INTO webhook_messages') &&
        query !== 'DELETE FROM webhook_messages WHERE received_at < ?'
      ) {
        throw new Error(`Unexpected SQL in webhook spike: ${query}`);
      }
      let messageId = '';
      let timestamp = '';
      let cutoff = '';
      return {
        bind(...values: string[]) {
          if (query.startsWith('INSERT OR IGNORE')) {
            [messageId, timestamp] = values;
          } else {
            [cutoff] = values;
          }
          return this;
        },
        async run() {
          if (query.startsWith('DELETE')) {
            let deleted = 0;
            for (const [id, received] of receivedAt) {
              if (received < cutoff) {
                receivedAt.delete(id);
                messages.delete(id);
                deleted += 1;
              }
            }
            return { success: true, meta: { changes: deleted } };
          }
          const wasInserted = !messages.has(messageId);
          messages.add(messageId);
          if (wasInserted) receivedAt.set(messageId, timestamp);
          return { success: true, meta: { changes: wasInserted ? 1 : 0 } };
        },
        async first<T>() {
          throw new Error('Unexpected D1 read in webhook-only test');
        },
        async all<T>() {
          throw new Error('Unexpected D1 list in webhook-only test');
        },
      };
    },
  };
  return { database, messages, receivedAt };
};

const signedPost = (body: string): Request => {
  const signature = createHmac('sha256', APP_SECRET).update(body).digest('hex');
  return new Request('https://seresta.example/webhook', {
    method: 'POST',
    headers: { 'x-hub-signature-256': `sha256=${signature}` },
    body,
  });
};

const payloadWithMessage = (id: string): string =>
  JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'synthetic-business-account',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: {
                display_phone_number: '15550000000',
                phone_number_id: 'synthetic-phone-number',
              },
              contacts: [
                {
                  profile: { name: 'Synthetic Contact' },
                  wa_id: '15551111111',
                },
              ],
              messages: [
                {
                  from: '15551111111',
                  id,
                  timestamp: '1794500000',
                  type: 'text',
                  text: { body: 'Synthetic test message [local:TEST-LOCAL]' },
                },
              ],
            },
          },
        ],
      },
    ],
  });

const payloadWithBsuidPinger = (id: string) => {
  const payload = JSON.parse(payloadWithMessage(id)) as {
    entry: Array<{
      changes: Array<{
        value: {
          contacts: Array<{
            profile: { username?: string };
            wa_id?: string;
            user_id?: string;
          }>;
          messages: Array<Record<string, unknown>>;
        };
      }>;
    }>;
  };
  const value = payload.entry[0]?.changes[0]?.value;
  const message = value?.messages[0];
  const contact = value?.contacts[0];
  if (!message || !contact) throw new Error('Expected test webhook data');
  delete message.from;
  delete contact.wa_id;
  Object.assign(message, { from_user_id: 'US.13491208655302741918' });
  Object.assign(contact, {
    user_id: 'US.13491208655302741918',
    profile: { username: 'meta.bsuid.pinger' },
  });
  return payload;
};

const makeEnv = (): {
  env: Env;
  messages: Set<string>;
  receivedAt: Map<string, string>;
} => {
  const { database, messages, receivedAt } = makeDatabase();
  return {
    env: {
      DB: database,
      META_WEBHOOK_VERIFY_TOKEN: VERIFY_TOKEN,
      META_APP_SECRET: APP_SECRET,
    },
    messages,
    receivedAt,
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Cloudflare webhook viability spike', () => {
  it('keeps the business-scoped sender ID and phone number for safe replies', () => {
    const payload: unknown = JSON.parse(
      payloadWithMessage('wamid.business-scoped-sender'),
    );
    if (
      typeof payload !== 'object' ||
      payload === null ||
      !('entry' in payload) ||
      !Array.isArray(payload.entry)
    ) {
      throw new Error('Expected a webhook entry');
    }
    const [entry] = payload.entry;
    if (
      typeof entry !== 'object' ||
      entry === null ||
      !('changes' in entry) ||
      !Array.isArray(entry.changes)
    ) {
      throw new Error('Expected webhook changes');
    }
    const [change] = entry.changes;
    if (
      typeof change !== 'object' ||
      change === null ||
      !('value' in change) ||
      typeof change.value !== 'object' ||
      change.value === null ||
      !('messages' in change.value) ||
      !Array.isArray(change.value.messages)
    ) {
      throw new Error('Expected webhook messages');
    }
    const [message] = change.value.messages;
    if (typeof message !== 'object' || message === null) {
      throw new Error('Expected a webhook message');
    }
    Object.assign(message, { from_user_id: 'US.1234567890abc' });

    const parsed = parseWebhookEvents(payload);
    const textMessage = parsed.textMessages[0];
    expect(textMessage).toMatchObject({
      senderId: 'US.1234567890abc',
      phoneNumber: '15551111111',
      phoneNumberId: 'synthetic-phone-number',
    });
    if (!textMessage) throw new Error('Expected a normalized text message');
    expect(matchesTestSender(textMessage, '+1 555 111 1111')).toBe(true);
    expect(matchesTestSender(textMessage, 'US.1234567890abc')).toBe(true);
    expect(matchesTestSender(textMessage, '+1 555 999 9999')).toBe(false);
  });

  it('uses the BSUID and username when a webhook omits both phone fields', () => {
    const payload = JSON.parse(
      payloadWithMessage('wamid.bsuid-without-phone'),
    ) as {
      entry: Array<{
        changes: Array<{
          value: {
            contacts: Array<{
              profile: { username?: string };
              wa_id?: string;
              user_id?: string;
              parent_user_id?: string;
            }>;
            messages: Array<Record<string, unknown>>;
          };
        }>;
      }>;
    };
    const value = payload.entry[0]?.changes[0]?.value;
    const message = value?.messages[0];
    const contact = value?.contacts[0];
    if (!message || !contact) throw new Error('Expected test webhook data');

    delete message.from;
    delete contact.wa_id;
    Object.assign(message, {
      from_user_id: 'US.13491208655302741918',
      from_parent_user_id: 'US.ENT.13491208655302741919',
    });
    Object.assign(contact, {
      user_id: 'US.13491208655302741918',
      parent_user_id: 'US.ENT.13491208655302741919',
      profile: { username: '@meta.bsuid.pinger' },
    });

    const parsed = parseWebhookEvents(payload);
    const textMessage = parsed.textMessages[0];
    expect(textMessage).toMatchObject({
      senderId: 'US.13491208655302741918',
      senderKind: 'bsuid',
      bsuid: 'US.13491208655302741918',
      parentBsuid: 'US.ENT.13491208655302741919',
      username: 'meta.bsuid.pinger',
    });
    expect(textMessage).not.toHaveProperty('phoneNumber');
    if (!textMessage) throw new Error('Expected a normalized text message');
    expect(matchesTestSender(textMessage, 'US.13491208655302741918')).toBe(true);
    expect(matchesTestSender(textMessage, '+1 555 111 1111')).toBe(false);
  });

  it('rejects a message without a valid phone or BSUID identity', () => {
    const payload = JSON.parse(payloadWithMessage('wamid.invalid-sender')) as {
      entry: Array<{
        changes: Array<{
          value: {
            contacts: Array<{ wa_id?: string }>;
            messages: Array<Record<string, unknown>>;
          };
        }>;
      }>;
    };
    const value = payload.entry[0]?.changes[0]?.value;
    const message = value?.messages[0];
    const contact = value?.contacts[0];
    if (!message || !contact) throw new Error('Expected test webhook data');

    Object.assign(message, { from: 'not-a-phone' });
    delete contact.wa_id;

    const parsed = parseWebhookEvents(payload);
    expect(parsed.textMessages).toHaveLength(0);
    expect(parsed.invalidMessageCount).toBe(1);
  });

  it('echoes only the configured BSUID pinger without invoking booking services', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>(
      async () => new Response(null, { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { env } = makeEnv();
    env.ENABLE_BSUID_PINGER_ECHO = 'true';
    env.WHATSAPP_PHONE_NUMBER_ID = 'synthetic-phone-number';
    env.WHATSAPP_ACCESS_TOKEN = 'synthetic-access-token';
    env.WHATSAPP_GRAPH_API_VERSION = 'v25.0';
    env.TEST_SENDER_ID = 'US.13491208655302741918';

    const pending: Promise<unknown>[] = [];
    const response = await worker.fetch(
      signedPost(JSON.stringify(payloadWithBsuidPinger('wamid.bsuid-pinger'))),
      env,
      { waitUntil: (promise) => pending.push(promise) },
    );
    await Promise.all(pending);

    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(
      'https://graph.facebook.com/v25.0/synthetic-phone-number/messages',
    );
    expect(JSON.parse(String(init?.body))).toMatchObject({
      recipient: 'US.13491208655302741918',
      text: { body: 'Prueba BSUID recibida correctamente.' },
    });
    expect(JSON.parse(String(init?.body))).not.toHaveProperty('to');
  });

  it('keeps the BSUID pinger disabled unless explicitly enabled', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const { env } = makeEnv();

    const response = await worker.fetch(
      signedPost(
        JSON.stringify(
          payloadWithBsuidPinger('wamid.bsuid-pinger-disabled'),
        ),
      ),
      env,
    );

    expect(response.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not use the test pinger path when its phone number is available', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const { env } = makeEnv();
    env.ENABLE_BSUID_PINGER_ECHO = 'true';
    env.WHATSAPP_PHONE_NUMBER_ID = 'synthetic-phone-number';
    env.WHATSAPP_ACCESS_TOKEN = 'synthetic-access-token';
    env.WHATSAPP_GRAPH_API_VERSION = 'v25.0';
    const payload = payloadWithBsuidPinger('wamid.bsuid-pinger-has-phone');
    const value = payload.entry[0]?.changes[0]?.value;
    const message = value?.messages[0];
    const contact = value?.contacts[0];
    if (!message || !contact) throw new Error('Expected test webhook data');
    Object.assign(message, { from: '15551111111' });
    Object.assign(contact, { wa_id: '15551111111' });

    const response = await worker.fetch(
      signedPost(JSON.stringify(payload)),
      env,
    );

    expect(response.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers Meta subscription verification only with the configured token', async () => {
    const { env } = makeEnv();
    const valid = await worker.fetch(
      new Request(
        `https://seresta.example/webhook?hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=challenge-123`,
      ),
      env,
    );
    const invalid = await worker.fetch(
      new Request(
        'https://seresta.example/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=challenge-123',
      ),
      env,
    );

    expect(valid.status).toBe(200);
    expect(await valid.text()).toBe('challenge-123');
    expect(invalid.status).toBe(403);
  });

  it('rejects invalid HMAC signatures without persisting message data', async () => {
    const { env, messages } = makeEnv();
    const response = await worker.fetch(
      new Request('https://seresta.example/webhook', {
        method: 'POST',
        headers: { 'x-hub-signature-256': 'sha256=00' },
        body: payloadWithMessage('wamid.invalid-signature'),
      }),
      env,
    );

    expect(response.status).toBe(401);
    expect(messages.size).toBe(0);
  });

  it('rejects webhook bodies over the limit before parsing or persistence', async () => {
    const { env, messages } = makeEnv();
    const response = await worker.fetch(
      new Request('https://seresta.example/webhook', {
        method: 'POST',
        body: new Uint8Array(MAX_WEBHOOK_BODY_BYTES + 1),
      }),
      env,
    );

    expect(response.status).toBe(413);
    expect(messages.size).toBe(0);
  });

  it('persists message IDs idempotently and does not store contact data', async () => {
    const { env, messages } = makeEnv();
    const body = payloadWithMessage('wamid.test-message');

    const first = await worker.fetch(signedPost(body), env);
    const retries = await Promise.all(
      Array.from({ length: 8 }, () => worker.fetch(signedPost(body), env)),
    );

    expect(first.status).toBe(200);
    expect(retries.every((response) => response.status === 200)).toBe(true);
    await expect(first.json()).resolves.toEqual({
      status: 'accepted',
      messageCount: 1,
      textMessageCount: 1,
      statusCount: 0,
      unsupportedMessageCount: 0,
      invalidMessageCount: 0,
    });
    expect(messages).toEqual(new Set(['wamid.test-message']));
    expect([...messages].join()).not.toContain('15551111111');
  });

  it('delivers synthetic webhook text to the shared conversation coordinator', async () => {
    const parsed = parseWebhookEvents(
      JSON.parse(payloadWithMessage('wamid.synthetic-core-contract')),
    );
    const message = parsed.textMessages[0];
    if (!message) throw new Error('Expected a normalized synthetic text message');

    const resolution = resolveBusiness({
      message: message.body,
      businesses: [
        {
          business: syntheticBusiness,
          routingCode: 'TEST-LOCAL',
          city: 'Bogotá',
          active: true,
        } satisfies BusinessDirectoryEntry,
      ],
      now: message.receivedAt,
    });
    if (resolution.kind !== 'resolved') {
      throw new Error('Expected the synthetic routing code to resolve a local');
    }

    const input = toIncomingConversationMessage(
      message,
      resolution.business,
    );
    expect(input).toEqual({
      business: syntheticBusiness,
      contactId: '15551111111',
      whatsappId: '15551111111',
      customerPhone: '15551111111',
      messageId: 'wamid.synthetic-core-contract',
      receivedAt: new Date(1_794_500_000_000),
      message: 'Synthetic test message',
    });

    const coordinator = new ConversationCoordinator(
      new MemoryConversationStore(),
    );
    const result = await coordinator.handleMessage(input);

    expect(result.conversation.businessId).toBe('synthetic-business');
    expect(result.conversation.contactId).toBe('15551111111');
    expect(result.conversation.whatsappId).toBe('15551111111');
    expect(result.reply).toMatch(/agendar una cita/i);
  });

  it('uses the business-scoped sender ID and classifies non-text messages', async () => {
    const { env, messages } = makeEnv();
    const body = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                messages: [
                  {
                    id: 'wamid.synthetic-interactive',
                    from_user_id: 'US.syntheticuser',
                    timestamp: '1794500000',
                    type: 'interactive',
                    interactive: {
                      type: 'button_reply',
                      button_reply: {
                        id: 'book',
                        title: 'Agendar',
                      },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const response = await worker.fetch(signedPost(body), env);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      messageCount: 1,
      textMessageCount: 0,
      statusCount: 0,
      unsupportedMessageCount: 1,
      invalidMessageCount: 0,
    });
    expect(messages).toEqual(new Set(['wamid.synthetic-interactive']));
  });

  it('acknowledges status-only notifications without storing them as messages', async () => {
    const { env, messages } = makeEnv();
    const body = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'synthetic-business-account',
          changes: [
            {
              field: 'messages',
              value: {
                messaging_product: 'whatsapp',
                statuses: [
                  {
                    id: 'wamid.synthetic-outgoing',
                    status: 'delivered',
                    timestamp: '1794500000',
                    recipient_id: '15551111111',
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const response = await worker.fetch(signedPost(body), env);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: 'accepted',
      messageCount: 0,
      textMessageCount: 0,
      statusCount: 1,
      unsupportedMessageCount: 0,
      invalidMessageCount: 0,
    });
    expect(messages.size).toBe(0);
  });

  it('prunes deduplication IDs older than eight days and keeps newer IDs', async () => {
    const { env, messages, receivedAt } = makeEnv();
    const now = Date.now();
    messages.add('old-id');
    messages.add('recent-id');
    receivedAt.set(
      'old-id',
      new Date(now - 8 * 24 * 60 * 60 * 1000 - 1).toISOString(),
    );
    receivedAt.set('recent-id', new Date(now).toISOString());

    await worker.scheduled({ cron: '17 3 * * *' }, env);
    expect(messages).toEqual(new Set(['recent-id']));
  });

  it('rejects malformed JSON after validating its signature', async () => {
    const { env } = makeEnv();
    const response = await worker.fetch(signedPost('{'), env);

    expect(response.status).toBe(400);
  });
});
