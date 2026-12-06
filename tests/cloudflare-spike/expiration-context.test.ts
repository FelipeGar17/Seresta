import { describe, expect, it } from 'vitest';
import {
  type D1Database,
  type Env,
  handleExpirationRequest,
} from '../../spikes/cloudflare-viability/src/expiration-worker.js';

interface ConversationRow {
  conversation_id: string;
  generation: number;
  expires_at: number;
  state: 'active' | 'closed';
  strategy: 'cron' | 'workflow';
  last_message_started_fresh: number;
}

const makeDatabase = (initial?: ConversationRow) => {
  let row = initial;
  const database: D1Database = {
    prepare(query: string) {
      if (!query.includes('INSERT INTO conversation_expirations')) {
        throw new Error(`Unexpected SQL in expiration spike: ${query}`);
      }
      let conversationId = '';
      let expiresAt = 0;
      let now = 0;
      return {
        bind(...values: (string | number | null)[]) {
          [conversationId, expiresAt, now] = [
            String(values[0]),
            Number(values[1]),
            Number(values[2]),
          ];
          return this;
        },
        async run() {
          throw new Error('Unexpected run() for conversation upsert');
        },
        async first<T>() {
          if (row?.conversation_id === conversationId) {
            const contextContinues =
              row.state === 'active' && row.expires_at > now;
            row = {
              ...row,
              generation: row.generation + 1,
              expires_at: expiresAt,
              state: 'active',
              strategy: 'cron',
              last_message_started_fresh: contextContinues ? 0 : 1,
            };
          } else {
            row = {
              conversation_id: conversationId,
              generation: 1,
              expires_at: expiresAt,
              state: 'active',
              strategy: 'cron',
              last_message_started_fresh: 1,
            };
          }
          return {
            conversationId: row.conversation_id,
            generation: row.generation,
            expiresAt: row.expires_at,
            state: row.state,
            strategy: row.strategy,
            last_message_started_fresh: row.last_message_started_fresh,
          } as T;
        },
        async all<T>() {
          return { results: [] as T[] };
        },
      };
    },
    async batch() {
      throw new Error('Unexpected D1 batch in conversation touch test');
    },
  };
  return { database, getRow: () => row };
};

const postMessage = (conversationId: string, ttlMs = 600_000): Request =>
  new Request('https://seresta.example/message', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversationId, ttlMs }),
  });

const makeEnv = (database: D1Database): Env => ({
  DB: database,
  CONVERSATION_EXPIRY: {
    async create() {
      throw new Error('Message touch must not schedule a Workflow');
    },
  },
});

describe('conversation expiration context', () => {
  it('starts fresh when a message arrives after expiry before Cron runs', async () => {
    const now = Date.now();
    const { database, getRow } = makeDatabase({
      conversation_id: 'synthetic-conversation',
      generation: 4,
      expires_at: now - 1,
      state: 'active',
      strategy: 'cron',
      last_message_started_fresh: 0,
    });

    const response = await handleExpirationRequest(
      postMessage('synthetic-conversation'),
      makeEnv(database),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      conversationId: 'synthetic-conversation',
      generation: 5,
      context: 'new',
    });
    expect(getRow()).toMatchObject({
      generation: 5,
      state: 'active',
      last_message_started_fresh: 1,
    });
  });

  it('continues an unexpired conversation when a message renews it', async () => {
    const now = Date.now();
    const { database, getRow } = makeDatabase({
      conversation_id: 'synthetic-conversation',
      generation: 2,
      expires_at: now + 60_000,
      state: 'active',
      strategy: 'cron',
      last_message_started_fresh: 1,
    });

    const response = await handleExpirationRequest(
      postMessage('synthetic-conversation'),
      makeEnv(database),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      conversationId: 'synthetic-conversation',
      generation: 3,
      context: 'continued',
    });
    expect(getRow()).toMatchObject({
      generation: 3,
      state: 'active',
      last_message_started_fresh: 0,
    });
  });

  it('rejects invalid touch requests', async () => {
    const { database } = makeDatabase();
    const response = await handleExpirationRequest(
      postMessage('invalid/id'),
      makeEnv(database),
    );

    expect(response.status).toBe(400);
  });
});
