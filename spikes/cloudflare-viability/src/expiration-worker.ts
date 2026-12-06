import {
  advanceFarewellAttempt,
  FAREWELL_MAX_ATTEMPTS,
  getWebhookMessageIdCutoff,
  type FarewellAttemptOutcome,
  type FarewellState,
} from './farewell-policy.js';

export interface D1Result {
  success: boolean;
  meta?: { changes?: number };
}

export interface D1PreparedStatement {
  bind(...values: (string | number | null)[]): D1PreparedStatement;
  run(): Promise<D1Result>;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>;
}

export interface ExpirationParams {
  conversationId: string;
  generation: number;
  expiresAt: number;
}

interface WorkflowInstance {
  id: string;
}

interface WorkflowBinding {
  create(options: {
    id: string;
    params: ExpirationParams;
  }): Promise<WorkflowInstance>;
}

export interface Env {
  DB: D1Database;
  CONVERSATION_EXPIRY: WorkflowBinding;
}

interface ExpirationRecord extends ExpirationParams {
  state: 'active' | 'closed';
  strategy: 'cron' | 'workflow';
}

interface ConversationTouchRecord extends ExpirationRecord {
  last_message_started_fresh: number;
}

interface FarewellRecord extends FarewellState {
  conversationId: string;
  generation: number;
  createdAt: number;
  updatedAt: number;
  claimToken: string | null;
  leaseExpiresAt: number | null;
}

interface FarewellAttemptRequest {
  conversationId: string;
  generation: number;
  outcome: FarewellAttemptOutcome;
  errorCode: string | null;
  claimToken: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const jsonResponse = (status: number, body: object): Response =>
  Response.json(body, { status });

const parseScheduleRequest = async (
  request: Request,
): Promise<{ conversationId: string; ttlMs: number } | undefined> => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return undefined;
  }
  if (!isRecord(body)) return undefined;
  const { conversationId, ttlMs } = body;
  if (
    typeof conversationId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,64}$/u.test(conversationId) ||
    typeof ttlMs !== 'number' ||
    !Number.isInteger(ttlMs) ||
    ttlMs < 0 ||
    ttlMs > 600_000
  ) {
    return undefined;
  }
  return { conversationId, ttlMs };
};

const parseFarewellClaimRequest = async (
  request: Request,
): Promise<
  | {
      conversationId: string;
      generation: number;
      leaseMs: number;
    }
  | undefined
> => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return undefined;
  }
  if (!isRecord(body)) return undefined;
  const { conversationId, generation, leaseMs } = body;
  if (
    typeof conversationId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,64}$/u.test(conversationId) ||
    typeof generation !== 'number' ||
    !Number.isSafeInteger(generation) ||
    generation < 1 ||
    typeof leaseMs !== 'number' ||
    !Number.isSafeInteger(leaseMs) ||
    leaseMs < 1_000 ||
    leaseMs > 300_000
  ) {
    return undefined;
  }
  return { conversationId, generation, leaseMs };
};

const scheduleExpiration = async (
  env: Env,
  conversationId: string,
  ttlMs: number,
  strategy: 'cron' | 'workflow',
): Promise<ExpirationRecord> => {
  const expiresAt = Date.now() + ttlMs;
  const row = await env.DB.prepare(
    `INSERT INTO conversation_expirations
       (conversation_id, generation, expires_at, state, strategy)
     VALUES (?, 1, ?, 'active', ?)
     ON CONFLICT(conversation_id) DO UPDATE SET
       generation = conversation_expirations.generation + 1,
       expires_at = excluded.expires_at,
       state = 'active',
       strategy = excluded.strategy
     RETURNING conversation_id AS conversationId, generation,
               expires_at AS expiresAt, state, strategy`,
  )
    .bind(conversationId, expiresAt, strategy)
    .first<ExpirationRecord>();
  if (!row) throw new Error('D1 did not return the scheduled expiration');

  if (strategy === 'workflow') {
    await env.CONVERSATION_EXPIRY.create({
      id: `${conversationId}-${row.generation}`,
      params: {
        conversationId,
        generation: row.generation,
        expiresAt: row.expiresAt,
      },
    });
  }
  return row;
};

const touchConversation = async (
  env: Env,
  conversationId: string,
  ttlMs: number,
  now: number,
): Promise<ConversationTouchRecord> => {
  const expiresAt = now + ttlMs;
  const row = await env.DB.prepare(
    `INSERT INTO conversation_expirations
       (conversation_id, generation, expires_at, state, strategy,
        last_message_started_fresh)
     VALUES (?, 1, ?, 'active', 'cron', 1)
     ON CONFLICT(conversation_id) DO UPDATE SET
       generation = conversation_expirations.generation + 1,
       last_message_started_fresh =
         CASE WHEN conversation_expirations.state = 'active'
                   AND conversation_expirations.expires_at > ?
              THEN 0 ELSE 1 END,
       expires_at = excluded.expires_at,
       state = 'active',
       strategy = 'cron'
     RETURNING conversation_id AS conversationId, generation,
               expires_at AS expiresAt, state, strategy,
               last_message_started_fresh`,
  )
    .bind(conversationId, expiresAt, now)
    .first<ConversationTouchRecord>();
  if (!row) throw new Error('D1 did not return the touched conversation');
  return row;
};

export const enqueueAndCloseWorkflowExpiration = async (
  db: D1Database,
  conversationId: string,
  generation: number,
  now: number,
): Promise<void> => {
  const results = await db.batch([
    db.prepare(
      `INSERT OR IGNORE INTO conversation_farewells
         (conversation_id, generation, status, attempts, next_attempt_at,
          created_at, updated_at)
       SELECT conversation_id, generation, 'pending', 0, ?, ?, ?
       FROM conversation_expirations
       WHERE conversation_id = ? AND generation = ? AND state = 'active'
         AND expires_at <= ?`,
    ).bind(now, now, now, conversationId, generation, now),
    db.prepare(
      `UPDATE conversation_expirations
       SET state = 'closed'
       WHERE conversation_id = ? AND generation = ? AND state = 'active'
         AND expires_at <= ?`,
    ).bind(conversationId, generation, now),
  ]);
  if (results.some((result) => !result.success)) {
    throw new Error('D1 could not enqueue and close the Workflow expiration');
  }
};

export const runExpirationMaintenance = async (
  db: D1Database,
  now: number,
): Promise<{
  closed: number;
  queued: number;
  purgedMessageIds: number;
  recoveredClaims: number;
}> => {
  const results = await db.batch([
    db.prepare(
      `INSERT OR IGNORE INTO conversation_farewells
         (conversation_id, generation, status, attempts, next_attempt_at,
          created_at, updated_at)
       SELECT conversation_id, generation, 'pending', 0, ?, ?, ?
       FROM conversation_expirations
       WHERE state = 'active' AND strategy = 'cron' AND expires_at <= ?`,
    ).bind(now, now, now, now),
    db.prepare(
      `UPDATE conversation_expirations
       SET state = 'closed'
       WHERE state = 'active' AND strategy = 'cron' AND expires_at <= ?`,
    ).bind(now),
    db.prepare(
      'DELETE FROM webhook_messages WHERE received_at < ?',
    ).bind(getWebhookMessageIdCutoff(now)),
    db.prepare(
      `UPDATE conversation_farewells
       SET status = 'uncertain',
           attempts = MIN(attempts + 1, ?),
           updated_at = ?, last_error_code = 'DELIVERY_LEASE_EXPIRED',
           claim_token = NULL, lease_expires_at = NULL
       WHERE status = 'sending' AND lease_expires_at <= ?`,
    ).bind(FAREWELL_MAX_ATTEMPTS, now, now),
  ]);
  if (results.some((result) => !result.success)) {
    throw new Error('D1 could not complete expiration maintenance');
  }
  return {
    queued: results[0].meta?.changes ?? 0,
    closed: results[1].meta?.changes ?? 0,
    purgedMessageIds: results[2].meta?.changes ?? 0,
    recoveredClaims: results[3].meta?.changes ?? 0,
  };
};

const parseFarewellAttemptRequest = async (
  request: Request,
): Promise<FarewellAttemptRequest | undefined> => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return undefined;
  }
  if (!isRecord(body)) return undefined;
  const { conversationId, generation, outcome, errorCode } = body;
  const { claimToken } = body;
  if (
    typeof conversationId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,64}$/u.test(conversationId) ||
    typeof generation !== 'number' ||
    !Number.isInteger(generation) ||
    generation < 1 ||
    !['accepted', 'retryable-failure', 'permanent-failure', 'uncertain'].includes(
      String(outcome),
    ) ||
    typeof claimToken !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/u.test(claimToken) ||
    (errorCode !== undefined &&
      errorCode !== null &&
      (typeof errorCode !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,64}$/u.test(errorCode)))
  ) {
    return undefined;
  }
  return {
    conversationId,
    generation,
    outcome: outcome as FarewellAttemptOutcome,
    errorCode: typeof errorCode === 'string' ? errorCode : null,
    claimToken,
  };
};

const farewellQuery = `SELECT conversation_id AS conversationId, generation,
  status, attempts, next_attempt_at AS nextAttemptAt,
  created_at AS createdAt, updated_at AS updatedAt,
  last_error_code AS lastErrorCode, claim_token AS claimToken,
  lease_expires_at AS leaseExpiresAt
  FROM conversation_farewells`;

const findFarewell = (
  db: D1Database,
  conversationId: string,
  generation: number,
): Promise<FarewellRecord | null> =>
  db
    .prepare(
      `${farewellQuery}
       WHERE conversation_id = ? AND generation = ?`,
    )
    .bind(conversationId, generation)
    .first<FarewellRecord>();

export const claimFarewellForDelivery = async (
  db: D1Database,
  conversationId: string,
  generation: number,
  now: number,
  leaseExpiresAt: number,
  claimToken: string,
): Promise<
  | { kind: 'claimed'; record: FarewellRecord }
  | { kind: 'missing' }
  | { kind: 'not-ready' }
> => {
  if (
    !Number.isSafeInteger(leaseExpiresAt) ||
    leaseExpiresAt <= now ||
    !/^[a-zA-Z0-9_-]{1,128}$/u.test(claimToken)
  ) {
    throw new Error('Invalid farewell delivery claim');
  }

  const result = await db
    .prepare(
      `UPDATE conversation_farewells
       SET status = 'sending', claim_token = ?, lease_expires_at = ?,
           updated_at = ?
       WHERE conversation_id = ? AND generation = ? AND status = 'pending'
         AND attempts < ? AND next_attempt_at <= ?`,
    )
    .bind(
      claimToken,
      leaseExpiresAt,
      now,
      conversationId,
      generation,
      FAREWELL_MAX_ATTEMPTS,
      now,
    )
    .run();
  if (!result.success) {
    throw new Error('D1 could not claim the farewell for delivery');
  }

  if (result.meta?.changes !== 1) {
    return (await findFarewell(db, conversationId, generation))
      ? { kind: 'not-ready' }
      : { kind: 'missing' };
  }

  const record = await findFarewell(db, conversationId, generation);
  if (!record) throw new Error('D1 lost the claimed farewell record');
  return { kind: 'claimed', record };
};

const recordFarewellAttempt = async (
  db: D1Database,
  input: FarewellAttemptRequest,
  now: number,
): Promise<
  | { kind: 'updated'; record: FarewellRecord }
  | { kind: 'missing' }
  | { kind: 'not-ready' }
  | { kind: 'conflict' }
> => {
  const current = await findFarewell(
    db,
    input.conversationId,
    input.generation,
  );
  if (!current) return { kind: 'missing' };
  if (
    current.status !== 'sending' ||
    current.claimToken !== input.claimToken ||
    current.leaseExpiresAt === null ||
    current.leaseExpiresAt <= now
  ) {
    return { kind: 'conflict' };
  }

  const next = advanceFarewellAttempt(
    current,
    input.outcome,
    now,
    input.errorCode,
  );
  if (!next) return { kind: 'not-ready' };

  const result = await db
    .prepare(
      `UPDATE conversation_farewells
       SET status = ?, attempts = ?, next_attempt_at = ?, updated_at = ?,
           last_error_code = ?, claim_token = NULL, lease_expires_at = NULL
       WHERE conversation_id = ? AND generation = ? AND status = 'sending'
         AND claim_token = ? AND attempts = ? AND lease_expires_at > ?
         AND EXISTS (
           SELECT 1 FROM conversation_expirations
           WHERE conversation_id = ? AND generation = ? AND state = 'closed'
         )`,
    )
    .bind(
      next.status,
      next.attempts,
      next.nextAttemptAt,
      now,
      next.lastErrorCode,
      input.conversationId,
      input.generation,
      input.claimToken,
      current.attempts,
      now,
      input.conversationId,
      input.generation,
    )
    .run();
  if (!result.success) {
    throw new Error('D1 could not record the farewell attempt');
  }
  if (result.meta?.changes !== 1) return { kind: 'conflict' };

  const updated = await findFarewell(
    db,
    input.conversationId,
    input.generation,
  );
  if (!updated) throw new Error('D1 lost the updated farewell record');
  return { kind: 'updated', record: updated };
};

export const handleExpirationRequest = async (
  request: Request,
  env: Env,
): Promise<Response> => {
  const url = new URL(request.url);
  if (url.pathname === '/schedule' && request.method === 'POST') {
    const strategy = url.searchParams.get('strategy');
    if (strategy !== 'cron' && strategy !== 'workflow') {
      return jsonResponse(400, { error: 'strategy must be cron or workflow' });
    }
    const input = await parseScheduleRequest(request);
    if (!input) {
      return jsonResponse(400, {
        error: 'Expected conversationId and ttlMs between 0 and 600000',
      });
    }
    const record = await scheduleExpiration(
      env,
      input.conversationId,
      input.ttlMs,
      strategy,
    );
    return jsonResponse(202, record);
  }

  if (url.pathname === '/message' && request.method === 'POST') {
    const input = await parseScheduleRequest(request);
    if (!input) {
      return jsonResponse(400, {
        error: 'Expected conversationId and ttlMs between 0 and 600000',
      });
    }
    const record = await touchConversation(
      env,
      input.conversationId,
      input.ttlMs,
      Date.now(),
    );
    return jsonResponse(200, {
      conversationId: record.conversationId,
      generation: record.generation,
      expiresAt: record.expiresAt,
      context: record.last_message_started_fresh === 1 ? 'new' : 'continued',
    });
  }

  if (url.pathname === '/farewell' && request.method === 'GET') {
    const conversationId = url.searchParams.get('conversationId');
    const generationValue = Number(url.searchParams.get('generation'));
    if (
      !conversationId ||
      !/^[a-zA-Z0-9_-]{1,64}$/u.test(conversationId) ||
      !Number.isInteger(generationValue) ||
      generationValue < 1
    ) {
      return jsonResponse(400, {
        error: 'conversationId and a positive generation are required',
      });
    }
    const record = await findFarewell(env.DB, conversationId, generationValue);
    return record
      ? jsonResponse(200, record)
      : jsonResponse(404, { error: 'farewell not found' });
  }

  if (url.pathname === '/farewell/claim' && request.method === 'POST') {
    const input = await parseFarewellClaimRequest(request);
    if (!input) {
      return jsonResponse(400, {
        error: 'Invalid farewell claim request',
      });
    }
    const now = Date.now();
    const claimToken = crypto.randomUUID();
    const result = await claimFarewellForDelivery(
      env.DB,
      input.conversationId,
      input.generation,
      now,
      now + input.leaseMs,
      claimToken,
    );
    if (result.kind === 'missing') {
      return jsonResponse(404, { error: 'farewell not found' });
    }
    if (result.kind === 'not-ready') {
      return jsonResponse(409, {
        error: 'farewell is not due or already claimed',
      });
    }
    return jsonResponse(200, {
      claimToken,
      leaseExpiresAt: result.record.leaseExpiresAt,
    });
  }

  if (url.pathname === '/farewell/attempt' && request.method === 'POST') {
    const input = await parseFarewellAttemptRequest(request);
    if (!input) {
      return jsonResponse(400, { error: 'Invalid synthetic farewell result' });
    }
    const result = await recordFarewellAttempt(env.DB, input, Date.now());
    if (result.kind === 'missing') {
      return jsonResponse(404, { error: 'farewell not found' });
    }
    if (result.kind !== 'updated') {
      return jsonResponse(409, {
        error: 'farewell is not due, is terminal, or changed concurrently',
      });
    }
    return jsonResponse(200, result.record);
  }

  if (url.pathname === '/state' && request.method === 'GET') {
    const conversationId = url.searchParams.get('conversationId');
    if (!conversationId) {
      return jsonResponse(400, { error: 'conversationId is required' });
    }
    const record = await env.DB.prepare(
      `SELECT conversation_id, generation, expires_at, state, strategy
       FROM conversation_expirations WHERE conversation_id = ?`,
    )
      .bind(conversationId)
      .first<ExpirationRecord>();
    return record
      ? jsonResponse(200, record)
      : jsonResponse(404, { error: 'expiration not found' });
  }

  return new Response('Not found', { status: 404 });
};
