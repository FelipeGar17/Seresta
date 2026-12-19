import { WorkflowEntrypoint } from 'cloudflare:workers';
import {
  enqueueAndCloseWorkflowExpiration,
  handleExpirationRequest,
  runExpirationMaintenance,
  type Env,
  type ExpirationParams,
} from './expiration-worker.js';

export class ConversationExpiryWorkflow extends WorkflowEntrypoint<
  Env,
  ExpirationParams
> {
  override async run(
    event: { payload: Readonly<ExpirationParams> },
    step: {
      sleepUntil(name: string, timestamp: number): Promise<void>;
      do<T>(name: string, callback: () => Promise<T>): Promise<T>;
    },
  ): Promise<void> {
    const { conversationId, generation, expiresAt } = event.payload;
    await step.sleepUntil('wait-for-expiration', expiresAt);
    await step.do('close-if-still-current', async () => {
      await enqueueAndCloseWorkflowExpiration(
        this.env.DB,
        conversationId,
        generation,
        Date.now(),
      );
    });
  }
}

const worker = {
  fetch: handleExpirationRequest,
  async scheduled(
    _controller: ScheduledController,
    env: Env,
  ): Promise<void> {
    await runExpirationMaintenance(env.DB, Date.now());
  },
};

export default worker;
