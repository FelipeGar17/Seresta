import type { IncomingConversationMessage } from '../../../src/core/conversation/coordinator.js';
import type { ConfiguracionNegocio } from '../../../src/core/types.js';
import { stripRoutingCode } from './business-resolver.js';

type WebhookMessageRecord = Record<string, unknown>;

export interface NormalizedTextMessage {
  messageId: string;
  senderId: string;
  phoneNumber?: string;
  phoneNumberId?: string;
  receivedAt: Date;
  body: string;
}

export interface ParsedWebhookEvents {
  messageIds: string[];
  textMessages: NormalizedTextMessage[];
  statusCount: number;
  unsupportedMessageCount: number;
  invalidMessageCount: number;
}

export const toIncomingConversationMessage = (
  message: NormalizedTextMessage,
  business: ConfiguracionNegocio,
): IncomingConversationMessage => ({
  business,
  contactId: message.senderId,
  whatsappId: message.senderId,
  ...(message.phoneNumber ? { customerPhone: message.phoneNumber } : {}),
  messageId: message.messageId,
  receivedAt: message.receivedAt,
  message: stripRoutingCode(message.body),
});

const normalizeSenderId = (value: string): string =>
  /^[A-Z]{2}\./u.test(value)
    ? value
    : value.replace(/\D/gu, '');

export const matchesTestSender = (
  message: NormalizedTextMessage,
  allowedSenderId: string,
): boolean => {
  const allowed = normalizeSenderId(allowedSenderId);
  return (
    normalizeSenderId(message.senderId) === allowed ||
    (message.phoneNumber !== undefined &&
      normalizeSenderId(message.phoneNumber) === allowed)
  );
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

const parseTimestamp = (value: unknown): Date | undefined => {
  if (
    typeof value !== 'string' ||
    !/^\d+$/u.test(value) ||
    !Number.isSafeInteger(Number(value))
  ) {
    return undefined;
  }
  const date = new Date(Number(value) * 1000);
  return Number.isNaN(date.getTime()) ? undefined : date;
};

const getSenderId = (message: WebhookMessageRecord): string | undefined => {
  if (isNonEmptyString(message.from_user_id)) return message.from_user_id;
  if (isNonEmptyString(message.from)) return message.from;
  return undefined;
};

export const parseWebhookEvents = (payload: unknown): ParsedWebhookEvents => {
  const messageIds = new Set<string>();
  const textMessages: NormalizedTextMessage[] = [];
  let statusCount = 0;
  let unsupportedMessageCount = 0;
  let invalidMessageCount = 0;

  if (!isRecord(payload) || !Array.isArray(payload.entry)) {
    return {
      messageIds: [],
      textMessages,
      statusCount,
      unsupportedMessageCount,
      invalidMessageCount,
    };
  }

  for (const entry of payload.entry) {
    if (!isRecord(entry) || !Array.isArray(entry.changes)) continue;
    for (const change of entry.changes) {
      if (
        !isRecord(change) ||
        change.field !== 'messages' ||
        !isRecord(change.value)
      ) {
        continue;
      }

      const { messages, statuses } = change.value;
      if (Array.isArray(statuses)) statusCount += statuses.length;
      if (!Array.isArray(messages)) continue;
      const metadata = isRecord(change.value.metadata)
        ? change.value.metadata
        : undefined;
      const phoneNumberId = isNonEmptyString(metadata?.phone_number_id)
        ? metadata.phone_number_id
        : undefined;

      for (const candidate of messages) {
        if (!isRecord(candidate)) {
          invalidMessageCount += 1;
          continue;
        }
        const message: WebhookMessageRecord = candidate;
        if (isNonEmptyString(message.id)) messageIds.add(message.id);

        if (
          !isNonEmptyString(message.id) ||
          !isNonEmptyString(message.type) ||
          !getSenderId(message)
        ) {
          invalidMessageCount += 1;
          continue;
        }
        if (message.type !== 'text') {
          unsupportedMessageCount += 1;
          continue;
        }

        const timestamp = parseTimestamp(message.timestamp);
        const text = isRecord(message.text) ? message.text.body : undefined;
        if (timestamp === undefined || !isNonEmptyString(text)) {
          invalidMessageCount += 1;
          continue;
        }

        const senderId = getSenderId(message);
        if (!senderId) {
          invalidMessageCount += 1;
          continue;
        }
        textMessages.push({
          messageId: message.id,
          senderId,
          ...(isNonEmptyString(message.from)
            ? { phoneNumber: message.from }
            : {}),
          ...(phoneNumberId ? { phoneNumberId } : {}),
          receivedAt: timestamp,
          body: text,
        });
      }
    }
  }

  return {
    messageIds: [...messageIds],
    textMessages,
    statusCount,
    unsupportedMessageCount,
    invalidMessageCount,
  };
};
