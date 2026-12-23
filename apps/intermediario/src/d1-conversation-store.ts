import type {
  Conversation,
  ConversationMessage,
  Identifier,
  ReservationData,
} from '../../../packages/core/src/types.js';
import type { ConversationStore } from '../../../packages/core/src/conversation/store.js';
import type { D1Database } from './shared/contracts.js';

type SerializedConversation = Omit<
  Conversation,
  'createdAt' | 'updatedAt' | 'expiresAt' | 'messages' | 'data'
> & {
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  messages: Array<Omit<ConversationMessage, 'createdAt'> & { createdAt: string }>;
  data: Omit<
    ReservationData,
    'requestedDate' | 'startsAt' | 'endsAt' | 'occupiedEndsAt'
  > & {
    requestedDate?: string;
    startsAt?: string;
    endsAt?: string;
    occupiedEndsAt?: string;
  };
};

interface ConversationRow {
  payload: string;
}

const parseDate = (value: string, field: string): Date => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`D1 returned an invalid conversation ${field}`);
  }
  return date;
};

const decodeConversation = (payload: string): Conversation => {
  let serialized: SerializedConversation;
  try {
    serialized = JSON.parse(payload) as SerializedConversation;
  } catch {
    throw new Error('D1 returned an invalid conversation payload');
  }
  if (
    typeof serialized !== 'object' ||
    serialized === null ||
    !Array.isArray(serialized.messages) ||
    typeof serialized.data !== 'object' ||
    serialized.data === null
  ) {
    throw new Error('D1 returned an invalid conversation payload');
  }

  const {
    requestedDate,
    startsAt,
    endsAt,
    occupiedEndsAt,
    ...remainingData
  } = serialized.data;
  return {
    ...serialized,
    createdAt: parseDate(serialized.createdAt, 'createdAt'),
    updatedAt: parseDate(serialized.updatedAt, 'updatedAt'),
    expiresAt:
      serialized.expiresAt === null
        ? null
        : parseDate(serialized.expiresAt, 'expiresAt'),
    messages: serialized.messages.map((message) => ({
      ...message,
      createdAt: parseDate(message.createdAt, 'message.createdAt'),
    })),
    data: {
      ...remainingData,
      ...(requestedDate && {
        requestedDate: parseDate(requestedDate, 'data.requestedDate'),
      }),
      ...(startsAt && { startsAt: parseDate(startsAt, 'data.startsAt') }),
      ...(endsAt && { endsAt: parseDate(endsAt, 'data.endsAt') }),
      ...(occupiedEndsAt && {
        occupiedEndsAt: parseDate(occupiedEndsAt, 'data.occupiedEndsAt'),
      }),
    },
  };
};

export class D1ConversationStore implements ConversationStore {
  constructor(private readonly database: D1Database) {}

  async get(id: Identifier): Promise<Conversation | null> {
    const row = await this.database
      .prepare('SELECT payload FROM conversations WHERE id = ?')
      .bind(id)
      .first<ConversationRow>();
    if (!row) return null;
    if (typeof row.payload !== 'string') {
      throw new Error('D1 returned an invalid conversation row');
    }
    return decodeConversation(row.payload);
  }

  async getByContact(
    businessId: Identifier,
    contactId: Identifier,
    now: Date = new Date(),
  ): Promise<Conversation | null> {
    const row = await this.database
      .prepare(
        `SELECT payload
         FROM conversations
         WHERE business_id = ?
           AND contact_id = ?
           AND state NOT IN ('completed', 'cancelled', 'expired')
           AND (expires_at IS NULL OR expires_at > ?)
         ORDER BY updated_at DESC
         LIMIT 1`,
      )
      .bind(businessId, contactId, now.toISOString())
      .first<ConversationRow>();
    if (!row) return null;
    if (typeof row.payload !== 'string') {
      throw new Error('D1 returned an invalid conversation row');
    }
    return decodeConversation(row.payload);
  }

  async save(conversation: Conversation): Promise<void> {
    const result = await this.database
      .prepare(
        `INSERT INTO conversations (
          id, business_id, contact_id, state, expires_at, updated_at, payload
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        conversation.id,
        conversation.businessId,
        conversation.contactId,
        conversation.state,
        conversation.expiresAt?.toISOString() ?? null,
        conversation.updatedAt.toISOString(),
        JSON.stringify(conversation),
      )
      .run();
    if (!result.success) {
      throw new Error('D1 could not save the conversation');
    }
  }

  async update(conversation: Conversation): Promise<void> {
    const result = await this.database
      .prepare(
        `UPDATE conversations
         SET business_id = ?, contact_id = ?, state = ?, expires_at = ?,
             updated_at = ?, payload = ?
         WHERE id = ?`,
      )
      .bind(
        conversation.businessId,
        conversation.contactId,
        conversation.state,
        conversation.expiresAt?.toISOString() ?? null,
        conversation.updatedAt.toISOString(),
        JSON.stringify(conversation),
        conversation.id,
      )
      .run();
    if (!result.success) {
      throw new Error('D1 could not update the conversation');
    }
    if ((result.meta?.changes ?? 0) === 0) {
      throw new Error(`Conversation "${conversation.id}" does not exist`);
    }
  }

  async delete(id: Identifier): Promise<void> {
    const result = await this.database
      .prepare('DELETE FROM conversations WHERE id = ?')
      .bind(id)
      .run();
    if (!result.success) {
      throw new Error('D1 could not delete the conversation');
    }
  }

  async deleteExpired(now: Date = new Date()): Promise<number> {
    const result = await this.database
      .prepare(
        'DELETE FROM conversations WHERE expires_at IS NOT NULL AND expires_at <= ?',
      )
      .bind(now.toISOString())
      .run();
    if (!result.success) {
      throw new Error('D1 could not delete expired conversations');
    }
    return result.meta?.changes ?? 0;
  }
}
