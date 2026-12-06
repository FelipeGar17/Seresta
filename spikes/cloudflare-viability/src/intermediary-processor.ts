import type { ConversationTurnResult } from '../../../src/core/conversation/coordinator.js';
import type { IncomingConversationHandler } from '../../../src/core/messaging/incoming-message-processor.js';
import type { RememberedBusiness } from './business-resolver.js';
import {
  resolveBusiness,
  type BusinessDirectoryEntry,
  type BusinessResolution,
} from './business-resolver.js';
import { toIncomingConversationMessage } from './webhook-events.js';
import type { NormalizedTextMessage } from './webhook-events.js';

export interface LastBusinessMemoryPort {
  get(customerKey: string, now: Date): Promise<RememberedBusiness | undefined>;
  saveConfirmed(
    customerKey: string,
    businessId: string,
    confirmedAt: Date,
  ): Promise<void>;
}

export type IntermediaryMessageOutcome =
  | {
      kind: 'local-selection-required';
      resolution: Exclude<BusinessResolution, { kind: 'resolved' }>;
    }
  | {
      kind: 'conversation';
      businessId: string;
      turn: ConversationTurnResult;
      lastBusinessMemory:
        | { status: 'not-updated' }
        | { status: 'saved' }
        | { status: 'failed'; error: string };
    };

export class IntermediaryMessageProcessor {
  constructor(
    private readonly businesses: BusinessDirectoryEntry[],
    private readonly coordinator: IncomingConversationHandler,
    private readonly lastBusinessMemory: LastBusinessMemoryPort,
  ) {}

  async handle(
    message: NormalizedTextMessage,
    customerKey: string,
  ): Promise<IntermediaryMessageOutcome> {
    const now = message.receivedAt;
    let resolution = resolveBusiness({
      message: message.body,
      businesses: this.businesses,
      now,
    });

    if (resolution.kind === 'not-found') {
      const rememberedBusiness = await this.lastBusinessMemory.get(
        customerKey,
        now,
      );
      resolution = resolveBusiness({
        message: message.body,
        businesses: this.businesses,
        rememberedBusiness,
        now,
      });
    }

    if (resolution.kind !== 'resolved') {
      return { kind: 'local-selection-required', resolution };
    }

    const turn = await this.coordinator.handleMessage(
      toIncomingConversationMessage(message, resolution.business),
    );
    if (turn.conversation.state !== 'awaiting-acknowledgment') {
      return {
        kind: 'conversation',
        businessId: resolution.business.businessId,
        turn,
        lastBusinessMemory: { status: 'not-updated' },
      };
    }

    try {
      await this.lastBusinessMemory.saveConfirmed(
        customerKey,
        resolution.business.businessId,
        turn.conversation.updatedAt,
      );
      return {
        kind: 'conversation',
        businessId: resolution.business.businessId,
        turn,
        lastBusinessMemory: { status: 'saved' },
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.error(
        `No se pudo actualizar la memoria del último local: ${detail}`,
      );
      return {
        kind: 'conversation',
        businessId: resolution.business.businessId,
        turn,
        lastBusinessMemory: { status: 'failed', error: detail },
      };
    }
  }
}
