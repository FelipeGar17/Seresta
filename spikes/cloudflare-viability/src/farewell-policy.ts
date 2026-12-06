export const WEBHOOK_MESSAGE_ID_RETENTION_MS = 8 * 24 * 60 * 60 * 1000;
export const FAREWELL_MAX_ATTEMPTS = 3;
export const FAREWELL_RETRY_DELAYS_MS = [30_000, 120_000] as const;

export type FarewellStatus =
  | 'pending'
  | 'sending'
  | 'submitted'
  | 'failed'
  | 'uncertain';
export type FarewellAttemptOutcome =
  | 'accepted'
  | 'retryable-failure'
  | 'permanent-failure'
  | 'uncertain';

export interface FarewellState {
  status: FarewellStatus;
  attempts: number;
  nextAttemptAt: number;
  lastErrorCode: string | null;
}

export const getWebhookMessageIdCutoff = (now: number): string =>
  new Date(now - WEBHOOK_MESSAGE_ID_RETENTION_MS).toISOString();

export const advanceFarewellAttempt = (
  current: FarewellState,
  outcome: FarewellAttemptOutcome,
  now: number,
  errorCode: string | null,
): FarewellState | undefined => {
  if (
    (current.status !== 'pending' && current.status !== 'sending') ||
    current.attempts >= FAREWELL_MAX_ATTEMPTS ||
    current.nextAttemptAt > now
  ) {
    return undefined;
  }

  const attempts = current.attempts + 1;
  if (outcome === 'accepted') {
    return {
      status: 'submitted',
      attempts,
      nextAttemptAt: current.nextAttemptAt,
      lastErrorCode: null,
    };
  }
  if (outcome === 'permanent-failure') {
    return {
      status: 'failed',
      attempts,
      nextAttemptAt: current.nextAttemptAt,
      lastErrorCode: errorCode,
    };
  }
  if (outcome === 'uncertain') {
    return {
      status: 'uncertain',
      attempts,
      nextAttemptAt: current.nextAttemptAt,
      lastErrorCode: errorCode,
    };
  }
  if (attempts >= FAREWELL_MAX_ATTEMPTS) {
    return {
      status: 'failed',
      attempts,
      nextAttemptAt: current.nextAttemptAt,
      lastErrorCode: errorCode,
    };
  }

  return {
    status: 'pending',
    attempts,
    nextAttemptAt: now + FAREWELL_RETRY_DELAYS_MS[attempts - 1],
    lastErrorCode: errorCode,
  };
};
