import { parseBusinessConfig } from '../../../../packages/core/src/config/load-config.js';
import { ConversationCoordinator } from '../../../../packages/core/src/conversation/coordinator.js';
import type { ReservationCalendar } from '../../../../packages/core/src/reservations/reservation-calendar.js';
import type { D1Database } from '../shared/contracts.js';
import { D1BusinessDirectoryStore } from '../business-directory-store.js';
import { D1BusinessSelectionStore } from '../business-selection-store.js';
import { D1ConversationStore } from '../d1-conversation-store.js';
import {
  createCustomerLookupKey,
  D1LastBusinessStore,
} from '../last-business-store.js';
import { D1ReservationRepository } from '../d1-reservation-repository.js';
import { IntermediaryMessageProcessor } from '../intermediary-processor.js';
import type { NormalizedTextMessage } from '../webhook-events.js';

export const createIntermediaryEngine = (options: {
  database: D1Database;
  calendar: ReservationCalendar;
  customerLookupSecret: string;
}) => {
  const directory = new D1BusinessDirectoryStore(options.database, {
    serialize() {
      throw new Error('The multi-business engine does not write the business directory');
    },
    parse(serialized) {
      const value: unknown = JSON.parse(serialized);
      return parseBusinessConfig(value);
    },
  });
  const coordinator = new ConversationCoordinator(
    new D1ConversationStore(options.database),
    {
      reservations: new D1ReservationRepository(options.database),
      calendar: options.calendar,
    },
  );
  const processor = new IntermediaryMessageProcessor(
    directory,
    coordinator,
    new D1LastBusinessStore(options.database),
    new D1BusinessSelectionStore(options.database),
  );

  return {
    async handle(message: NormalizedTextMessage) {
      const customerKey = await createCustomerLookupKey(
        message.senderId,
        options.customerLookupSecret,
      );
      return processor.handle(message, customerKey);
    },
  };
};
