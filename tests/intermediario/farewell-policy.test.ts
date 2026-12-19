import { describe, expect, it } from 'vitest';
import {
  advanceFarewellAttempt,
  FAREWELL_MAX_ATTEMPTS,
  FAREWELL_RETRY_DELAYS_MS,
  getWebhookMessageIdCutoff,
  WEBHOOK_MESSAGE_ID_RETENTION_MS,
  type FarewellState,
} from '../../spikes/cloudflare-viability/src/farewell-policy.js';

const pendingFarewell = (nextAttemptAt = 0): FarewellState => ({
  status: 'pending',
  attempts: 0,
  nextAttemptAt,
  lastErrorCode: null,
});

describe('farewell retry policy', () => {
  it('schedules two bounded retries after the initial attempt', () => {
    const firstFailure = advanceFarewellAttempt(
      pendingFarewell(),
      'retryable-failure',
      1_000,
      'TEMPORARY',
    );
    expect(firstFailure).toEqual({
      status: 'pending',
      attempts: 1,
      nextAttemptAt: 1_000 + FAREWELL_RETRY_DELAYS_MS[0],
      lastErrorCode: 'TEMPORARY',
    });

    const secondFailure = advanceFarewellAttempt(
      firstFailure!,
      'retryable-failure',
      firstFailure!.nextAttemptAt,
      'TEMPORARY',
    );
    expect(secondFailure).toEqual({
      status: 'pending',
      attempts: 2,
      nextAttemptAt:
        firstFailure!.nextAttemptAt + FAREWELL_RETRY_DELAYS_MS[1],
      lastErrorCode: 'TEMPORARY',
    });

    const finalFailure = advanceFarewellAttempt(
      secondFailure!,
      'retryable-failure',
      secondFailure!.nextAttemptAt,
      'TEMPORARY',
    );
    expect(finalFailure).toMatchObject({
      status: 'failed',
      attempts: FAREWELL_MAX_ATTEMPTS,
      lastErrorCode: 'TEMPORARY',
    });
  });

  it('does not retry a permanent failure or an uncertain send', () => {
    const permanent = advanceFarewellAttempt(
      pendingFarewell(),
      'permanent-failure',
      1_000,
      'INVALID_RECIPIENT',
    );
    const uncertain = advanceFarewellAttempt(
      pendingFarewell(),
      'uncertain',
      1_000,
      'TIMEOUT',
    );

    expect(permanent).toMatchObject({
      status: 'failed',
      attempts: 1,
    });
    expect(uncertain).toMatchObject({
      status: 'uncertain',
      attempts: 1,
    });
    expect(
      advanceFarewellAttempt(uncertain!, 'retryable-failure', 1_000, 'TEMP'),
    ).toBeUndefined();
  });

  it('stops after acceptance and rejects attempts before their due time', () => {
    const delayed = pendingFarewell(5_000);
    expect(
      advanceFarewellAttempt(delayed, 'retryable-failure', 4_999, 'TEMP'),
    ).toBeUndefined();

    const accepted = advanceFarewellAttempt(
      delayed,
      'accepted',
      delayed.nextAttemptAt,
      null,
    );
    expect(accepted).toMatchObject({ status: 'submitted', attempts: 1 });
    expect(
      advanceFarewellAttempt(accepted!, 'retryable-failure', 10_000, 'TEMP'),
    ).toBeUndefined();
  });

  it('retains webhook message IDs for eight days', () => {
    const now = Date.UTC(2026, 10, 12);
    expect(WEBHOOK_MESSAGE_ID_RETENTION_MS).toBe(8 * 24 * 60 * 60 * 1000);
    expect(getWebhookMessageIdCutoff(now)).toBe(
      new Date(now - 8 * 24 * 60 * 60 * 1000).toISOString(),
    );
  });
});
