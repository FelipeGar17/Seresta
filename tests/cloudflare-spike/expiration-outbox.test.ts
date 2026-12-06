import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type D1Database,
  type D1PreparedStatement,
  type D1Result,
  type Env,
  claimFarewellForDelivery,
  handleExpirationRequest,
  runExpirationMaintenance,
} from '../../spikes/cloudflare-viability/src/expiration-worker.js';

const migrationPaths = [
  '../../spikes/cloudflare-viability/migrations/0001_webhook_messages.sql',
  '../../spikes/cloudflare-viability/migrations/0002_conversation_expirations.sql',
  '../../spikes/cloudflare-viability/migrations/0004_conversation_message_context.sql',
  '../../spikes/cloudflare-viability/migrations/0005_farewell_outbox_and_retention.sql',
  '../../spikes/cloudflare-viability/migrations/0006_farewell_delivery_claims.sql',
];

const openDatabases: Database.Database[] = [];

const makeDatabase = (): { native: Database.Database; d1: D1Database } => {
  const native = new Database(':memory:');
  openDatabases.push(native);
  for (const path of migrationPaths) {
    native.exec(readFileSync(new URL(path, import.meta.url), 'utf8'));
  }

  const executors = new WeakMap<D1PreparedStatement, () => D1Result>();
  const d1: D1Database = {
    prepare(query: string) {
      const statement = native.prepare(query);
      let values: (string | number | null)[] = [];
      const execute = (): D1Result => {
        const result = statement.run(...values);
        return { success: true, meta: { changes: Number(result.changes) } };
      };
      const prepared: D1PreparedStatement = {
        bind(...boundValues) {
          values = boundValues;
          return prepared;
        },
        async run() {
          return execute();
        },
        async first<T>() {
          return (statement.get(...values) as T | undefined) ?? null;
        },
        async all<T>() {
          return { results: statement.all(...values) as T[] };
        },
      };
      executors.set(prepared, execute);
      return prepared;
    },
    async batch(statements) {
      return native
        .transaction(() =>
          statements.map((statement) => {
            const execute = executors.get(statement);
            if (!execute) throw new Error('Unknown prepared statement');
            return execute();
          }),
        )();
    },
  };
  return { native, d1 };
};

const openEnv = (db: D1Database): Env => ({
  DB: db,
  CONVERSATION_EXPIRY: {
    async create() {
      throw new Error('No Workflow is used in this test');
    },
  },
});

const seedExpiredConversation = (
  db: Database.Database,
  conversationId: string,
  generation: number,
  expiresAt: number,
): void => {
  db.prepare(
    `INSERT INTO conversation_expirations
       (conversation_id, generation, expires_at, state, strategy)
     VALUES (?, ?, ?, 'active', 'cron')`,
  ).run(conversationId, generation, expiresAt);
};

const postAttempt = (
  conversationId: string,
  generation: number,
  outcome: string,
  claimToken: string,
): Request =>
  new Request('https://seresta.example/farewell/attempt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversationId, generation, outcome, claimToken }),
  });

const postClaim = (
  conversationId: string,
  generation: number,
  leaseMs: number,
): Request =>
  new Request('https://seresta.example/farewell/claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conversationId, generation, leaseMs }),
  });

afterEach(() => {
  vi.useRealTimers();
  for (const database of openDatabases.splice(0)) database.close();
});

describe('expiration outbox and webhook-ID retention', () => {
  it('preserves existing outbox rows and enforces claim state during migration', () => {
    const native = new Database(':memory:');
    openDatabases.push(native);
    for (const path of migrationPaths.slice(0, -1)) {
      native.exec(readFileSync(new URL(path, import.meta.url), 'utf8'));
    }
    native
      .prepare(
        `INSERT INTO conversation_farewells
           (conversation_id, generation, status, attempts, next_attempt_at,
            created_at, updated_at, last_error_code)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('legacy-pending', 1, 'pending', 1, 200, 100, 150, 'TEMPORARY');
    native
      .prepare(
        `INSERT INTO conversation_farewells
           (conversation_id, generation, status, attempts, next_attempt_at,
            created_at, updated_at, last_error_code)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('legacy-submitted', 2, 'submitted', 1, 100, 100, 110, null);

    const claimMigration = migrationPaths.at(-1);
    if (!claimMigration) throw new Error('Missing delivery claim migration');
    native.exec(
      readFileSync(new URL(claimMigration, import.meta.url), 'utf8'),
    );

    expect(
      native
        .prepare(
          `SELECT conversation_id, generation, status, attempts,
                  next_attempt_at, last_error_code, claim_token,
                  lease_expires_at
           FROM conversation_farewells ORDER BY conversation_id`,
        )
        .all(),
    ).toEqual([
      {
        conversation_id: 'legacy-pending',
        generation: 1,
        status: 'pending',
        attempts: 1,
        next_attempt_at: 200,
        last_error_code: 'TEMPORARY',
        claim_token: null,
        lease_expires_at: null,
      },
      {
        conversation_id: 'legacy-submitted',
        generation: 2,
        status: 'submitted',
        attempts: 1,
        next_attempt_at: 100,
        last_error_code: null,
        claim_token: null,
        lease_expires_at: null,
      },
    ]);

    expect(() =>
      native
        .prepare(
          `UPDATE conversation_farewells SET status = 'sending'
           WHERE conversation_id = ? AND generation = ?`,
        )
        .run('legacy-pending', 1),
    ).toThrow();
    expect(() =>
      native
        .prepare(
          `UPDATE conversation_farewells
           SET status = 'sending', claim_token = ?, lease_expires_at = ?
           WHERE conversation_id = ? AND generation = ?`,
        )
        .run('migration-test-claim', 500, 'legacy-pending', 1),
    ).not.toThrow();
  });

  it('enqueues one farewell per expired generation and prunes IDs older than eight days', async () => {
    const { native, d1 } = makeDatabase();
    const now = Date.UTC(2026, 10, 12);
    seedExpiredConversation(native, 'synthetic-chat', 3, now - 1);
    seedExpiredConversation(native, 'active-chat', 1, now + 60_000);
    native
      .prepare(
        'INSERT INTO webhook_messages (message_id, received_at) VALUES (?, ?)',
      )
      .run('synthetic-old-id', new Date(now - 9 * 24 * 60 * 60 * 1000).toISOString());
    native
      .prepare(
        'INSERT INTO webhook_messages (message_id, received_at) VALUES (?, ?)',
      )
      .run('synthetic-recent-id', new Date(now - 24 * 60 * 60 * 1000).toISOString());

    await expect(runExpirationMaintenance(d1, now)).resolves.toEqual({
      queued: 1,
      closed: 1,
      purgedMessageIds: 1,
      recoveredClaims: 0,
    });
    await expect(runExpirationMaintenance(d1, now + 1)).resolves.toEqual({
      queued: 0,
      closed: 0,
      purgedMessageIds: 0,
      recoveredClaims: 0,
    });

    expect(
      native
        .prepare(
          `SELECT status, attempts FROM conversation_farewells
           WHERE conversation_id = ? AND generation = ?`,
        )
        .get('synthetic-chat', 3),
    ).toEqual({ status: 'pending', attempts: 0 });
    expect(
      native
        .prepare('SELECT message_id FROM webhook_messages ORDER BY message_id')
        .all(),
    ).toEqual([{ message_id: 'synthetic-recent-id' }]);
  });

  it('enforces three attempts and keeps uncertain sends out of automatic retries', async () => {
    vi.useFakeTimers();
    const now = Date.UTC(2026, 10, 12);
    vi.setSystemTime(now);
    const { native, d1 } = makeDatabase();
    seedExpiredConversation(native, 'retry-chat', 1, now - 1);
    seedExpiredConversation(native, 'uncertain-chat', 1, now - 1);
    await runExpirationMaintenance(d1, now);
    const env = openEnv(d1);

    const claimResponse = await handleExpirationRequest(
      postClaim('retry-chat', 1, 20_000),
      env,
    );
    expect(claimResponse.status).toBe(200);
    const { claimToken } = (await claimResponse.json()) as {
      claimToken: string;
    };
    const first = await handleExpirationRequest(
      postAttempt('retry-chat', 1, 'retryable-failure', claimToken),
      env,
    );
    expect(first.status).toBe(200);
    await expect(first.json()).resolves.toMatchObject({
      status: 'pending',
      attempts: 1,
      nextAttemptAt: now + 30_000,
    });

    const early = await handleExpirationRequest(
      postAttempt('retry-chat', 1, 'retryable-failure', claimToken),
      env,
    );
    expect(early.status).toBe(409);

    vi.setSystemTime(now + 30_000);
    await expect(
      claimFarewellForDelivery(
        d1,
        'retry-chat',
        1,
        now + 30_000,
        now + 50_000,
        'claim-second',
      ),
    ).resolves.toMatchObject({ kind: 'claimed' });
    const second = await handleExpirationRequest(
      postAttempt('retry-chat', 1, 'retryable-failure', 'claim-second'),
      env,
    );
    await expect(second.json()).resolves.toMatchObject({
      status: 'pending',
      attempts: 2,
      nextAttemptAt: now + 150_000,
    });

    vi.setSystemTime(now + 150_000);
    await expect(
      claimFarewellForDelivery(
        d1,
        'retry-chat',
        1,
        now + 150_000,
        now + 170_000,
        'claim-third',
      ),
    ).resolves.toMatchObject({ kind: 'claimed' });
    const third = await handleExpirationRequest(
      postAttempt('retry-chat', 1, 'retryable-failure', 'claim-third'),
      env,
    );
    await expect(third.json()).resolves.toMatchObject({
      status: 'failed',
      attempts: 3,
    });
    expect(
      (
        await handleExpirationRequest(
          postAttempt('retry-chat', 1, 'retryable-failure', 'claim-third'),
          env,
        )
      ).status,
    ).toBe(409);

    await expect(
      claimFarewellForDelivery(
        d1,
        'uncertain-chat',
        1,
        now + 150_000,
        now + 170_000,
        'claim-uncertain',
      ),
    ).resolves.toMatchObject({ kind: 'claimed' });
    const uncertain = await handleExpirationRequest(
      postAttempt('uncertain-chat', 1, 'uncertain', 'claim-uncertain'),
      env,
    );
    await expect(uncertain.json()).resolves.toMatchObject({
      status: 'uncertain',
      attempts: 1,
    });
    expect(
      (
        await handleExpirationRequest(
          postAttempt(
            'uncertain-chat',
            1,
            'retryable-failure',
            'claim-uncertain',
          ),
          env,
        )
      ).status,
    ).toBe(409);
  });

  it('allows only one concurrent sender to claim a due farewell', async () => {
    vi.useFakeTimers();
    const { native, d1 } = makeDatabase();
    const now = Date.UTC(2026, 10, 12);
    vi.setSystemTime(now);
    seedExpiredConversation(native, 'claimed-chat', 1, now - 1);
    await runExpirationMaintenance(d1, now);

    const claims = await Promise.all([
      claimFarewellForDelivery(
        d1,
        'claimed-chat',
        1,
        now,
        now + 30_000,
        'worker-one',
      ),
      claimFarewellForDelivery(
        d1,
        'claimed-chat',
        1,
        now,
        now + 30_000,
        'worker-two',
      ),
    ]);

    expect(claims.filter((claim) => claim.kind === 'claimed')).toHaveLength(1);
    expect(claims.filter((claim) => claim.kind === 'not-ready')).toHaveLength(1);
    const successfulClaim = claims.find((claim) => claim.kind === 'claimed');
    if (!successfulClaim || successfulClaim.kind !== 'claimed') {
      throw new Error('Expected exactly one successful farewell claim');
    }
    const claimToken = successfulClaim.record.claimToken;
    if (!claimToken) throw new Error('Claim token was not persisted');
    const attemptResponses = await Promise.all([
      handleExpirationRequest(
        postAttempt('claimed-chat', 1, 'accepted', claimToken),
        openEnv(d1),
      ),
      handleExpirationRequest(
        postAttempt('claimed-chat', 1, 'accepted', claimToken),
        openEnv(d1),
      ),
    ]);
    expect(attemptResponses.map((response) => response.status).sort()).toEqual([
      200,
      409,
    ]);
    expect(
      native
        .prepare(
          `SELECT status, attempts, claim_token
           FROM conversation_farewells
           WHERE conversation_id = ? AND generation = ?`,
        )
        .get('claimed-chat', 1),
    ).toEqual({ status: 'submitted', attempts: 1, claim_token: null });
  });

  it('marks an expired delivery claim uncertain instead of retrying it', async () => {
    const { native, d1 } = makeDatabase();
    const now = Date.UTC(2026, 10, 12);
    seedExpiredConversation(native, 'stale-claim-chat', 1, now - 1);
    await runExpirationMaintenance(d1, now);
    await expect(
      claimFarewellForDelivery(
        d1,
        'stale-claim-chat',
        1,
        now,
        now + 5_000,
        'stale-worker',
      ),
    ).resolves.toMatchObject({ kind: 'claimed' });

    await expect(runExpirationMaintenance(d1, now + 5_000)).resolves.toEqual({
      queued: 0,
      closed: 0,
      purgedMessageIds: 0,
      recoveredClaims: 1,
    });
    expect(
      native
        .prepare(
          `SELECT status, attempts, last_error_code, claim_token,
                  lease_expires_at
           FROM conversation_farewells
           WHERE conversation_id = ? AND generation = ?`,
        )
        .get('stale-claim-chat', 1),
    ).toEqual({
      status: 'uncertain',
      attempts: 1,
      last_error_code: 'DELIVERY_LEASE_EXPIRED',
      claim_token: null,
      lease_expires_at: null,
    });
    await expect(
      claimFarewellForDelivery(
        d1,
        'stale-claim-chat',
        1,
        now + 5_001,
        now + 10_000,
        'second-worker',
      ),
    ).resolves.toMatchObject({ kind: 'not-ready' });
  });
});
