import { describe, expect, it } from 'vitest';
import worker, {
  type Env,
} from '../../spikes/cloudflare-viability/src/google-oauth-probe.js';

const makeEnv = (
  overrides: Partial<Env> = {},
): Env => ({
  DB: {
    prepare() {
      throw new Error('D1 should not be accessed in this test.');
    },
  },
  GOOGLE_OAUTH_CLIENT_ID: '',
  GOOGLE_OAUTH_CLIENT_SECRET: '',
  GOOGLE_TEST_CALENDAR_ID: '',
  ...overrides,
});

describe('Google OAuth viability probe', () => {
  it('does not start authorization without credentials and a test Calendar ID', async () => {
    const response = await worker.fetch(
      new Request('http://localhost:8787/oauth/start'),
      makeEnv(),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: 'Google OAuth credentials and a test Calendar ID are required.',
    });
  });

  it('does not start authorization without a test Calendar ID', async () => {
    const response = await worker.fetch(
      new Request('http://localhost:8787/oauth/start'),
      makeEnv({
        GOOGLE_OAUTH_CLIENT_ID: 'client-id',
        GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret',
      }),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: 'Google OAuth credentials and a test Calendar ID are required.',
    });
  });

  it('rejects callback state that is missing before accessing D1', async () => {
    const response = await worker.fetch(
      new Request('http://localhost:8787/oauth/callback?code=synthetic-code'),
      makeEnv(),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: 'OAuth state is missing, expired, or has already been used.',
    });
  });

  it('rejects non-GET methods', async () => {
    const response = await worker.fetch(
      new Request('http://localhost:8787/oauth/start', { method: 'POST' }),
      makeEnv(),
    );

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET');
  });
});
