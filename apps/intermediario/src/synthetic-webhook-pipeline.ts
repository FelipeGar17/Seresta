import { createCustomerLookupKey } from './last-business-store.js';
import type { IntermediaryMessageProcessor } from './intermediary-processor.js';
import { parseWebhookEvents } from './webhook-events.js';

export interface SyntheticWebhookReply {
  messageId: string;
  outcome: 'selection-required' | 'conversation';
  businessId?: string;
  text: string;
}

export interface SyntheticWebhookResult {
  replies: SyntheticWebhookReply[];
  statusCount: number;
  unsupportedMessageCount: number;
  invalidMessageCount: number;
}

export const runSyntheticWebhookPipeline = async (
  payload: unknown,
  processor: IntermediaryMessageProcessor,
  customerLookupSecret: string,
): Promise<SyntheticWebhookResult> => {
  const events = parseWebhookEvents(payload);
  const replies: SyntheticWebhookReply[] = [];

  for (const message of events.textMessages) {
    const customerKey = await createCustomerLookupKey(
      message.senderId,
      customerLookupSecret,
    );
    const outcome = await processor.handle(message, customerKey);
    replies.push(
      outcome.kind === 'conversation'
        ? {
            messageId: message.messageId,
            outcome: 'conversation',
            businessId: outcome.businessId,
            text: outcome.turn.reply,
          }
        : {
            messageId: message.messageId,
            outcome: 'selection-required',
            text: outcome.text,
          },
    );
  }

  return {
    replies,
    statusCount: events.statusCount,
    unsupportedMessageCount: events.unsupportedMessageCount,
    invalidMessageCount: events.invalidMessageCount,
  };
};
