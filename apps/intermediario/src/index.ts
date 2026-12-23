import { parseBusinessConfig } from '../../../packages/core/src/config/load-config.js';
import { ConversationCoordinator } from '../../../packages/core/src/conversation/coordinator.js';
import { IncomingMessageProcessor } from '../../../packages/core/src/messaging/incoming-message-processor.js';
import { D1ConversationStore } from './d1-conversation-store.js';
import { D1IncomingMessageStore } from './d1-incoming-message-store.js';
import { D1ReservationRepository } from './d1-reservation-repository.js';
import type { D1Database } from './shared/contracts.js';
export type {
  D1Database,
  D1PreparedStatement,
  D1Result,
} from './shared/contracts.js';
import {
  MAX_WEBHOOK_BODY_BYTES,
  WEBHOOK_MESSAGE_ID_RETENTION_MS,
} from './webhook-policy.js';
import {
  matchesTestSender,
  parseWebhookEvents,
} from './webhook-events.js';

export interface Env {
  DB: D1Database;
  META_WEBHOOK_VERIFY_TOKEN: string;
  META_APP_SECRET: string;
  ENABLE_BSUID_PINGER_ECHO?: string;
  TEST_SENDER_ID?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_GRAPH_API_VERSION?: string;
  SERESTA_TEST_BUSINESS_CONFIG?: string;
  GOOGLE_OAUTH_CLIENT_ID?: string;
  GOOGLE_OAUTH_CLIENT_SECRET?: string;
  GOOGLE_REFRESH_TOKEN?: string;
  CUSTOMER_LOOKUP_HMAC_SECRET?: string;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const bytesToHex = (bytes: Uint8Array): string =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const hexToBytes = (hex: string): Uint8Array | undefined => {
  if (!/^(?:[0-9a-f]{2})+$/iu.test(hex)) return undefined;
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
};

const constantTimeEqual = (left: Uint8Array, right: Uint8Array): boolean => {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ right[index];
  }
  return difference === 0;
};

const verifyWebhookSignature = async (
  body: ArrayBuffer,
  signatureHeader: string | null,
  appSecret: string,
): Promise<boolean> => {
  if (!signatureHeader?.startsWith('sha256=')) return false;
  const signature = hexToBytes(signatureHeader.slice('sha256='.length));
  if (!signature) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(appSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const expected = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, body),
  );
  return constantTimeEqual(signature, expected);
};

const matchesSecret = (candidate: string, expected: string): boolean => {
  const candidateBytes = new TextEncoder().encode(candidate);
  const expectedBytes = new TextEncoder().encode(expected);
  return constantTimeEqual(candidateBytes, expectedBytes);
};

const jsonResponse = (status: number, body: Record<string, unknown>): Response =>
  Response.json(body, { status });

const handleVerification = (request: Request, env: Env): Response => {
  const url = new URL(request.url);
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge');
  const tokenMatches =
    token !== null && matchesSecret(token, env.META_WEBHOOK_VERIFY_TOKEN);

  if (
    mode !== 'subscribe' ||
    token === null ||
    challenge === null ||
    !tokenMatches
  ) {
    return new Response('Forbidden', { status: 403 });
  }
  return new Response(challenge, { status: 200 });
};

const handleNotification = async (
  request: Request,
  env: Env,
  context?: WorkerExecutionContext,
): Promise<Response> => {
  const contentLength = request.headers.get('content-length');
  if (
    contentLength !== null &&
    (!/^\d+$/u.test(contentLength) ||
      Number(contentLength) > MAX_WEBHOOK_BODY_BYTES)
  ) {
    return new Response('Payload too large', { status: 413 });
  }

  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let bodySize = 0;
  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bodySize += value.byteLength;
      if (bodySize > MAX_WEBHOOK_BODY_BYTES) {
        await reader.cancel();
        return new Response('Payload too large', { status: 413 });
      }
      chunks.push(value);
    }
    reader.releaseLock();
  }
  const bodyBuffer = new ArrayBuffer(bodySize);
  const body = new Uint8Array(bodyBuffer);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const signatureValid = await verifyWebhookSignature(
    bodyBuffer,
    request.headers.get('x-hub-signature-256'),
    env.META_APP_SECRET,
  );
  if (!signatureValid) return new Response('Unauthorized', { status: 401 });

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return new Response('Invalid JSON', { status: 400 });
  }

  const events = parseWebhookEvents(payload);
  for (const messageId of events.messageIds) {
    const result = await env.DB.prepare(
      'INSERT OR IGNORE INTO webhook_messages (message_id, received_at) VALUES (?, ?)',
    )
      .bind(messageId, new Date().toISOString())
      .run();
    if (!result.success) {
      return jsonResponse(503, { error: 'Could not persist webhook event' });
    }
  }

  const isBsuidPingerMessage = (message: (typeof events.textMessages)[number]) =>
    message.senderKind === 'bsuid' &&
    message.username === 'meta.bsuid.pinger' &&
    message.phoneNumber === undefined;
  const bsuidPingerMessages =
    env.ENABLE_BSUID_PINGER_ECHO === 'true'
      ? events.textMessages.filter(
          (message) =>
            isBsuidPingerMessage(message) &&
            env.WHATSAPP_PHONE_NUMBER_ID !== undefined &&
            message.phoneNumberId === env.WHATSAPP_PHONE_NUMBER_ID,
        )
      : [];

  if (bsuidPingerMessages.length > 0) {
    const {
      WHATSAPP_ACCESS_TOKEN: accessToken,
      WHATSAPP_PHONE_NUMBER_ID: phoneNumberId,
      WHATSAPP_GRAPH_API_VERSION: graphApiVersion,
    } = env;
    if (!context || !accessToken || !phoneNumberId || !graphApiVersion) {
      return jsonResponse(503, {
        error: 'The BSUID test integration is missing required configuration.',
      });
    }

    try {
      const { createWhatsAppCloudTransport } = await import(
        './whatsapp-cloud-api.js'
      );
      const transport = createWhatsAppCloudTransport({
        accessToken,
        phoneNumberId,
        graphApiVersion,
      });
      context.waitUntil(
        Promise.all(
          bsuidPingerMessages.map((message) =>
            transport.sendMessage(
              message.senderId,
              'Prueba BSUID recibida correctamente.',
            ),
          ),
        ).catch((error: unknown) => {
          const detail = error instanceof Error ? error.message : String(error);
          console.error(`No se pudo responder al pinger BSUID: ${detail}`);
        }),
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.error(`No se pudo preparar la respuesta BSUID: ${detail}`);
      return jsonResponse(503, {
        error: 'The BSUID test integration could not send a reply.',
      });
    }
  }

  const testMessages = events.textMessages.filter(
    (message) =>
      !isBsuidPingerMessage(message) &&
      env.TEST_SENDER_ID &&
      env.WHATSAPP_PHONE_NUMBER_ID &&
      message.phoneNumberId === env.WHATSAPP_PHONE_NUMBER_ID &&
      matchesTestSender(message, env.TEST_SENDER_ID),
  );

  if (testMessages.length > 0) {
    if (env.CUSTOMER_LOOKUP_HMAC_SECRET !== undefined) {
      const {
        WHATSAPP_ACCESS_TOKEN: accessToken,
        WHATSAPP_PHONE_NUMBER_ID: phoneNumberId,
        WHATSAPP_GRAPH_API_VERSION: graphApiVersion,
        GOOGLE_OAUTH_CLIENT_ID: googleClientId,
        GOOGLE_OAUTH_CLIENT_SECRET: googleClientSecret,
        GOOGLE_REFRESH_TOKEN: googleRefreshToken,
        CUSTOMER_LOOKUP_HMAC_SECRET: customerLookupSecret,
      } = env;
      if (
        !context ||
        !accessToken ||
        !phoneNumberId ||
        !graphApiVersion ||
        !googleClientId ||
        !googleClientSecret ||
        !googleRefreshToken ||
        !customerLookupSecret
      ) {
        return jsonResponse(503, {
          error:
            'The multi-business test integration is missing required configuration.',
        });
      }

      try {
        const [
          { createIntermediaryEngine },
          { createWorkerCalendarConnector },
          { createWhatsAppCloudTransport },
        ] = await Promise.all([
          import('./engine/intermediary-engine.js'),
          import('./google-calendar-worker.js'),
          import('./whatsapp-cloud-api.js'),
        ]);
        const engine = createIntermediaryEngine({
          database: env.DB,
          calendar: createWorkerCalendarConnector({
            clientId: googleClientId,
            clientSecret: googleClientSecret,
            refreshToken: googleRefreshToken,
          }),
          customerLookupSecret,
        });
        const transport = createWhatsAppCloudTransport({
          accessToken,
          phoneNumberId,
          graphApiVersion,
        });
        context.waitUntil(
          Promise.all(
            testMessages.map(async (message) => {
              const outcome = await engine.handle(message);
              await transport.sendMessage(
                message.senderId,
                outcome.kind === 'conversation'
                  ? outcome.turn.reply
                  : outcome.text,
              );
            }),
          ).catch((error: unknown) => {
            const detail =
              error instanceof Error ? error.message : String(error);
            console.error(
              `No se pudo procesar el mensaje multi-local: ${detail}`,
            );
          }),
        );
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        console.error(
          `No se pudo preparar la integración multi-local: ${detail}`,
        );
        return jsonResponse(503, {
          error:
            'The multi-business test integration could not accept this message.',
        });
      }
    } else {
      const {
        WHATSAPP_ACCESS_TOKEN: accessToken,
        WHATSAPP_PHONE_NUMBER_ID: phoneNumberId,
        WHATSAPP_GRAPH_API_VERSION: graphApiVersion,
        SERESTA_TEST_BUSINESS_CONFIG: serializedBusinessConfig,
        GOOGLE_OAUTH_CLIENT_ID: googleClientId,
        GOOGLE_OAUTH_CLIENT_SECRET: googleClientSecret,
        GOOGLE_REFRESH_TOKEN: googleRefreshToken,
      } = env;
      if (
        !context ||
        !accessToken ||
        !phoneNumberId ||
        !graphApiVersion ||
        !serializedBusinessConfig ||
        !googleClientId ||
        !googleClientSecret ||
        !googleRefreshToken
      ) {
        return jsonResponse(503, {
          error: 'The live test integration is missing required configuration.',
        });
      }

      try {
        const businessConfigValue: unknown = JSON.parse(
          serializedBusinessConfig,
        );
        const businessConfig = parseBusinessConfig(businessConfigValue);
        const [
          { createWorkerCalendarConnector },
          { createWhatsAppCloudTransport },
        ] = await Promise.all([
          import('./google-calendar-worker.js'),
          import('./whatsapp-cloud-api.js'),
        ]);
        const coordinator = new ConversationCoordinator(
          new D1ConversationStore(env.DB),
          {
            reservations: new D1ReservationRepository(env.DB),
            calendar: createWorkerCalendarConnector({
              clientId: googleClientId,
              clientSecret: googleClientSecret,
              refreshToken: googleRefreshToken,
            }),
          },
        );
        const processor = new IncomingMessageProcessor(
          new D1IncomingMessageStore(env.DB),
          coordinator,
          createWhatsAppCloudTransport({
            accessToken,
            phoneNumberId,
            graphApiVersion,
          }),
          businessConfig,
        );

        for (const message of testMessages) {
          await processor.accept({
            messageId: message.messageId,
            contactId: message.senderId,
            whatsappId: message.senderId,
            ...(message.phoneNumber
              ? { customerPhone: message.phoneNumber }
              : {}),
            body: message.body,
            receivedAt: message.receivedAt,
          });
        }
        context.waitUntil(
          processor.drainPending().catch((error: unknown) => {
            const detail =
              error instanceof Error ? error.message : String(error);
            console.error(
              `No se pudo completar el procesamiento WhatsApp: ${detail}`,
            );
          }),
        );
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        console.error(`No se pudo preparar la integración de prueba: ${detail}`);
        return jsonResponse(503, {
          error:
            'The live test integration could not accept this message.',
        });
      }
    }
  }

  return jsonResponse(200, {
    status: 'accepted',
    messageCount: events.messageIds.length,
    textMessageCount: events.textMessages.length,
    statusCount: events.statusCount,
    unsupportedMessageCount: events.unsupportedMessageCount,
    invalidMessageCount: events.invalidMessageCount,
  });
};

const runWebhookMaintenance = async (
  db: D1Database,
  now: number,
): Promise<number> => {
  const result = await db
    .prepare('DELETE FROM webhook_messages WHERE received_at < ?')
    .bind(
      new Date(now - WEBHOOK_MESSAGE_ID_RETENTION_MS).toISOString(),
    )
    .run();
  if (!result.success) {
    throw new Error('D1 could not prune expired webhook message IDs');
  }
  return result.meta?.changes ?? 0;
};

const worker = {
  async fetch(
    request: Request,
    env: Env,
    context?: WorkerExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/webhook') return new Response('Not found', { status: 404 });

    if (request.method === 'GET') return handleVerification(request, env);
    if (request.method === 'POST') {
      return handleNotification(request, env, context);
    }
    return new Response('Method not allowed', {
      status: 405,
      headers: { Allow: 'GET, POST' },
    });
  },
  async scheduled(_controller: { cron: string }, env: Env): Promise<void> {
    await runWebhookMaintenance(env.DB, Date.now());
  },
};

export default worker;
