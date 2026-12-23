import type { Identifier } from '../../../packages/core/src/types.js';
import type {
  IncomingMessageInput,
  IncomingMessageRecord,
  IncomingMessageStatus,
  IncomingMessageStore,
} from '../../../packages/core/src/messaging/incoming-message-store.js';
import type { D1Database } from './shared/contracts.js';

interface IncomingMessageRow {
  message_id: string;
  business_id: string;
  contact_id: string;
  whatsapp_id: string | null;
  customer_phone: string | null;
  body: string;
  received_at: string;
  status: string;
  reply: string | null;
  failed_attempts: number;
}

const isIncomingMessageStatus = (
  value: string,
): value is IncomingMessageStatus =>
  [
    'pending',
    'processing',
    'reply-pending',
    'sent',
    'failed',
  ].includes(value);

const parseDate = (value: string): Date => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error('D1 returned an invalid incoming message timestamp');
  }
  return date;
};

const decode = (row: IncomingMessageRow): IncomingMessageRecord => {
  if (!isIncomingMessageStatus(row.status)) {
    throw new Error(`D1 returned an unknown incoming message status "${row.status}"`);
  }
  if (!Number.isSafeInteger(row.failed_attempts) || row.failed_attempts < 0) {
    throw new Error('D1 returned an invalid failed attempt count');
  }

  return {
    messageId: row.message_id,
    businessId: row.business_id,
    contactId: row.contact_id,
    whatsappId: row.whatsapp_id ?? row.contact_id,
    ...(row.customer_phone
      ? { customerPhone: row.customer_phone }
      : {}),
    body: row.body,
    receivedAt: parseDate(row.received_at),
    status: row.status,
    ...(row.reply === null ? {} : { reply: row.reply }),
    failedAttempts: row.failed_attempts,
  };
};

const selectMessage = `SELECT message_id, business_id, contact_id, whatsapp_id,
  customer_phone, body, received_at, status, reply, failed_attempts
  FROM incoming_messages`;

export class D1IncomingMessageStore implements IncomingMessageStore {
  constructor(private readonly database: D1Database) {}

  async enqueue(message: IncomingMessageInput): Promise<boolean> {
    if (
      typeof message.messageId !== 'string' ||
      message.messageId.trim().length === 0 ||
      typeof message.contactId !== 'string' ||
      message.contactId.trim().length === 0
    ) {
      throw new Error('Incoming message and contact IDs are required');
    }
    if (Number.isNaN(message.receivedAt.getTime())) {
      throw new Error('Incoming message timestamp is invalid');
    }

    const result = await this.database
      .prepare(
        `INSERT INTO incoming_messages (
          message_id, business_id, contact_id, whatsapp_id, customer_phone,
          body, received_at, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
        ON CONFLICT(message_id) DO NOTHING`,
      )
      .bind(
        message.messageId,
        message.businessId,
        message.contactId,
        message.whatsappId ?? message.contactId,
        message.customerPhone ?? null,
        message.body,
        message.receivedAt.toISOString(),
      )
      .run();
    if (!result.success) {
      throw new Error('D1 could not enqueue the incoming message');
    }
    return (result.meta?.changes ?? 0) === 1;
  }

  async listUndeliveredContactIds(): Promise<Identifier[]> {
    const result = await this.database
      .prepare(
        `SELECT contact_id
         FROM incoming_messages
         WHERE status NOT IN ('sent', 'failed')
         GROUP BY contact_id
         ORDER BY MIN(sequence)`,
      )
      .all<{ contact_id: string }>();
    if (!result.success || !result.results) {
      throw new Error('D1 could not list contacts with undelivered messages');
    }
    return result.results.map(({ contact_id }) => contact_id);
  }

  async getNextUndelivered(
    contactId: Identifier,
  ): Promise<IncomingMessageRecord | null> {
    const row = await this.database
      .prepare(
        `${selectMessage}
         WHERE contact_id = ? AND status NOT IN ('sent', 'failed')
         ORDER BY sequence
         LIMIT 1`,
      )
      .bind(contactId)
      .first<IncomingMessageRow>();
    return row ? decode(row) : null;
  }

  async claim(messageId: Identifier): Promise<IncomingMessageRecord | null> {
    const claimed = await this.database
      .prepare(
        `UPDATE incoming_messages
         SET status = 'processing'
         WHERE message_id = ? AND status = 'pending'`,
      )
      .bind(messageId)
      .run();
    if (!claimed.success) {
      throw new Error('D1 could not claim the incoming message');
    }
    if ((claimed.meta?.changes ?? 0) === 0) return null;

    const row = await this.database
      .prepare(`${selectMessage} WHERE message_id = ?`)
      .bind(messageId)
      .first<IncomingMessageRow>();
    return row ? decode(row) : null;
  }

  async saveReply(messageId: Identifier, reply: string): Promise<void> {
    const result = await this.database
      .prepare(
        `UPDATE incoming_messages
         SET reply = ?, status = 'reply-pending'
         WHERE message_id = ? AND status = 'processing'`,
      )
      .bind(reply, messageId)
      .run();
    if (!result.success) {
      throw new Error('D1 could not save the incoming message reply');
    }
    if ((result.meta?.changes ?? 0) === 0) {
      throw new Error(`Incoming message "${messageId}" is not processing`);
    }
  }

  async markSent(messageId: Identifier): Promise<void> {
    const result = await this.database
      .prepare(
        `UPDATE incoming_messages
         SET status = 'sent', contact_id = '', whatsapp_id = NULL,
             customer_phone = NULL, body = '', reply = NULL
         WHERE message_id = ? AND status = 'reply-pending'`,
      )
      .bind(messageId)
      .run();
    if (!result.success) {
      throw new Error('D1 could not mark the incoming message as sent');
    }
    if ((result.meta?.changes ?? 0) > 0) return;

    const current = await this.database
      .prepare('SELECT status FROM incoming_messages WHERE message_id = ?')
      .bind(messageId)
      .first<{ status: string }>();
    if (current?.status !== 'sent') {
      throw new Error(`Incoming message "${messageId}" has no pending reply`);
    }
  }

  async retry(messageId: Identifier): Promise<void> {
    const result = await this.database
      .prepare(
        `UPDATE incoming_messages
         SET status = 'pending', failed_attempts = failed_attempts + 1
         WHERE message_id = ? AND status = 'processing'`,
      )
      .bind(messageId)
      .run();
    if (!result.success) {
      throw new Error('D1 could not retry the incoming message');
    }
    if ((result.meta?.changes ?? 0) === 0) {
      throw new Error(`Incoming message "${messageId}" is not processing`);
    }
  }

  async markFailed(messageId: Identifier): Promise<void> {
    const result = await this.database
      .prepare(
        `UPDATE incoming_messages
         SET status = 'failed'
         WHERE message_id = ? AND status = 'processing'`,
      )
      .bind(messageId)
      .run();
    if (!result.success) {
      throw new Error('D1 could not quarantine the incoming message');
    }
    if ((result.meta?.changes ?? 0) === 0) {
      throw new Error(`Incoming message "${messageId}" is not processing`);
    }
  }

  async recoverInterrupted(): Promise<number> {
    const result = await this.database
      .prepare(
        `UPDATE incoming_messages
         SET status = 'pending', failed_attempts = failed_attempts + 1
         WHERE status = 'processing'`,
      )
      .run();
    if (!result.success) {
      throw new Error('D1 could not recover interrupted incoming messages');
    }
    return result.meta?.changes ?? 0;
  }
}
