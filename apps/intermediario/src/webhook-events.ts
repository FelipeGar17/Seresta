import type { IncomingConversationMessage } from '../../../packages/core/src/conversation/coordinator.js';
import type { ConfiguracionNegocio } from '../../../packages/core/src/types.js';
import { stripRoutingCode } from './business-resolver.js';
import {
  isBusinessScopedUserId,
  normalizePhoneNumber,
} from './sender-identity.js';

type WebhookMessageRecord = Record<string, unknown>;

export interface NormalizedTextMessage {
  messageId: string;
  senderId: string;
  senderKind: 'bsuid' | 'phone';
  bsuid?: string;
  parentBsuid?: string;
  username?: string;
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

export const matchesTestSender = (
  message: NormalizedTextMessage,
  allowedSenderId: string,
): boolean => {
  if (isBusinessScopedUserId(allowedSenderId)) {
    return message.senderKind === 'bsuid' && message.senderId === allowedSenderId;
  }

  const allowedPhone = normalizePhoneNumber(allowedSenderId);
  if (!allowedPhone) return false;
  return (
    normalizePhoneNumber(message.phoneNumber) === allowedPhone ||
    (message.senderKind === 'phone' &&
      normalizePhoneNumber(message.senderId) === allowedPhone)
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

const findSenderContact = (
  contacts: unknown[],
  message: WebhookMessageRecord,
): WebhookMessageRecord | undefined => {
  const fromBsuid = isBusinessScopedUserId(
    typeof message.from_user_id === 'string' ? message.from_user_id : '',
  )
    ? message.from_user_id
    : undefined;
  const fromParentBsuid = isBusinessScopedUserId(
    typeof message.from_parent_user_id === 'string'
      ? message.from_parent_user_id
      : '',
  )
    ? message.from_parent_user_id
    : undefined;
  const fromPhone = normalizePhoneNumber(message.from);

  const matchingContact = contacts.find((candidate) => {
    if (!isRecord(candidate)) return false;
    return (
      (fromBsuid !== undefined && candidate.user_id === fromBsuid) ||
      (fromParentBsuid !== undefined &&
        candidate.parent_user_id === fromParentBsuid) ||
      (fromPhone !== undefined &&
        normalizePhoneNumber(candidate.wa_id) === fromPhone)
    );
  });
  if (isRecord(matchingContact)) return matchingContact;

  const onlyContact = contacts.length === 1 ? contacts[0] : undefined;
  return isRecord(onlyContact) ? onlyContact : undefined;
};

const parseSenderIdentity = (
  message: WebhookMessageRecord,
  contacts: unknown[],
): Omit<
  NormalizedTextMessage,
  'messageId' | 'phoneNumberId' | 'receivedAt' | 'body'
> | undefined => {
  const contact = findSenderContact(contacts, message);
  const bsuid = [
    message.from_user_id,
    contact?.user_id,
  ].find(
    (value): value is string =>
      typeof value === 'string' && isBusinessScopedUserId(value),
  );
  const parentBsuid = [
    message.from_parent_user_id,
    contact?.parent_user_id,
  ].find(
    (value): value is string =>
      typeof value === 'string' && isBusinessScopedUserId(value),
  );
  const phoneNumber =
    normalizePhoneNumber(message.from) ??
    normalizePhoneNumber(contact?.wa_id);
  const senderId = bsuid ?? phoneNumber;
  if (!senderId) return undefined;

  const profile = isRecord(contact?.profile) ? contact.profile : undefined;
  const rawUsername = isNonEmptyString(profile?.username)
    ? profile.username.trim()
    : undefined;

  return {
    senderId,
    senderKind: bsuid ? 'bsuid' : 'phone',
    ...(bsuid ? { bsuid } : {}),
    ...(parentBsuid ? { parentBsuid } : {}),
    ...(rawUsername
      ? { username: rawUsername.replace(/^@/u, '') }
      : {}),
    ...(phoneNumber ? { phoneNumber } : {}),
  };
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
      const contacts = Array.isArray(change.value.contacts)
        ? change.value.contacts
        : [];

      for (const candidate of messages) {
        if (!isRecord(candidate)) {
          invalidMessageCount += 1;
          continue;
        }
        const message: WebhookMessageRecord = candidate;
        if (isNonEmptyString(message.id)) messageIds.add(message.id);

        if (
          !isNonEmptyString(message.id) ||
          !isNonEmptyString(message.type)
        ) {
          invalidMessageCount += 1;
          continue;
        }
        const identity = parseSenderIdentity(message, contacts);
        if (!identity) {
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

        textMessages.push({
          messageId: message.id,
          ...identity,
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
