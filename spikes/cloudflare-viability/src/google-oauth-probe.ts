import { Auth, google } from 'googleapis';

interface D1PreparedStatement {
  bind(...values: (string | number)[]): D1PreparedStatement;
  run(): Promise<{ success: boolean }>;
  first<T>(): Promise<T | null>;
}

interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

export interface Env {
  DB: D1Database;
  GOOGLE_OAUTH_CLIENT_ID: string;
  GOOGLE_OAUTH_CLIENT_SECRET: string;
  GOOGLE_TEST_CALENDAR_ID: string;
}

interface OAuthStateRow {
  code_verifier: string;
}

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned';
const STATE_TTL_MS = 10 * 60 * 1000;

const jsonResponse = (
  status: number,
  body: Record<string, unknown>,
): Response => Response.json(body, { status });

const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/u, '');

const sha256Base64Url = async (value: string): Promise<string> =>
  base64Url(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)),
    ),
  );

const createOAuthClient = (
  requestUrl: URL,
  env: Env,
): InstanceType<typeof google.auth.OAuth2> => {
  const redirectUri = `${requestUrl.origin}/oauth/callback`;
  return new google.auth.OAuth2(
    env.GOOGLE_OAUTH_CLIENT_ID,
    env.GOOGLE_OAUTH_CLIENT_SECRET,
    redirectUri,
  );
};

const beginAuthorization = async (
  requestUrl: URL,
  env: Env,
): Promise<Response> => {
  if (
    !env.GOOGLE_OAUTH_CLIENT_ID ||
    !env.GOOGLE_OAUTH_CLIENT_SECRET ||
    !env.GOOGLE_TEST_CALENDAR_ID
  ) {
    return jsonResponse(503, {
      error: 'Google OAuth credentials and a test Calendar ID are required.',
    });
  }

  const oauthClient = createOAuthClient(requestUrl, env);
  const { codeVerifier, codeChallenge } =
    await oauthClient.generateCodeVerifierAsync();
  const stateBytes = crypto.getRandomValues(new Uint8Array(32));
  const state = base64Url(stateBytes);
  const stateHash = await sha256Base64Url(state);
  const expiresAt = Date.now() + STATE_TTL_MS;

  await env.DB.prepare(
    'DELETE FROM google_oauth_probe_states WHERE expires_at <= ?',
  )
    .bind(Date.now())
    .run();

  const saved = await env.DB.prepare(
    'INSERT INTO google_oauth_probe_states (state_hash, code_verifier, expires_at) VALUES (?, ?, ?)',
  )
    .bind(stateHash, codeVerifier, expiresAt)
    .run();
  if (!saved.success) {
    throw new Error('Could not persist the one-time OAuth state.');
  }

  const authorizationUrl = oauthClient.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [CALENDAR_SCOPE],
    state,
    code_challenge: codeChallenge,
    code_challenge_method: Auth.CodeChallengeMethod.S256,
  });
  return Response.redirect(authorizationUrl, 302);
};

const takeOAuthState = async (
  requestUrl: URL,
  env: Env,
): Promise<OAuthStateRow | null> => {
  const state = requestUrl.searchParams.get('state');
  if (!state || state.length > 256) return null;

  const stateHash = await sha256Base64Url(state);
  return env.DB.prepare(
    `DELETE FROM google_oauth_probe_states
     WHERE state_hash = ? AND expires_at > ?
     RETURNING code_verifier`,
  )
    .bind(stateHash, Date.now())
    .first<OAuthStateRow>();
};

const completeAuthorization = async (
  requestUrl: URL,
  env: Env,
): Promise<Response> => {
  const state = await takeOAuthState(requestUrl, env);
  if (!state) {
    return jsonResponse(400, {
      error: 'OAuth state is missing, expired, or has already been used.',
    });
  }

  const providerError = requestUrl.searchParams.get('error');
  if (providerError) {
    return jsonResponse(400, {
      error: 'Google authorization was not completed.',
    });
  }

  const code = requestUrl.searchParams.get('code');
  if (!code) {
    return jsonResponse(400, {
      error: 'Google did not return an authorization code.',
    });
  }

  const oauthClient = createOAuthClient(requestUrl, env);
  const calendar = google.calendar({ version: 'v3', auth: oauthClient });
  let stage = 'authorization code exchange';
  let refreshToken: string | undefined;
  let temporaryEventId: string | undefined;
  const cleanupFailures: Array<'event' | 'token'> = [];

  try {
    const { tokens } = await oauthClient.getToken({
      code,
      codeVerifier: state.code_verifier,
    });
    const issuedRefreshToken = tokens.refresh_token;
    if (typeof issuedRefreshToken !== 'string' || issuedRefreshToken.length === 0) {
      throw new Error('Google did not issue an offline refresh token.');
    }
    refreshToken = issuedRefreshToken;
    if (!tokens.scope?.split(' ').includes(CALENDAR_SCOPE)) {
      throw new Error('The required Calendar scope was not granted.');
    }

    oauthClient.setCredentials(tokens);
    const startsAt = new Date(Date.now() + 60 * 60 * 1000);
    const endsAt = new Date(startsAt.getTime() + 60 * 1000);
    const summary = `Seresta temporary Cloudflare validation ${crypto.randomUUID()}`;
    stage = 'temporary event creation';
    const created = await calendar.events.insert({
      calendarId: env.GOOGLE_TEST_CALENDAR_ID,
      requestBody: {
        summary,
        visibility: 'private',
        transparency: 'transparent',
        start: { dateTime: startsAt.toISOString() },
        end: { dateTime: endsAt.toISOString() },
      },
    });
    temporaryEventId = created.data.id ?? undefined;
    if (!temporaryEventId) {
      throw new Error('Google did not return the temporary event ID.');
    }

    stage = 'temporary event read';
    const read = await calendar.events.get({
      calendarId: env.GOOGLE_TEST_CALENDAR_ID,
      eventId: temporaryEventId,
    });
    if (
      read.data.id !== temporaryEventId ||
      read.data.summary !== summary ||
      read.data.transparency !== 'transparent'
    ) {
      throw new Error('Google returned an unexpected temporary event.');
    }

    stage = 'temporary event deletion';
    await calendar.events.delete({
      calendarId: env.GOOGLE_TEST_CALENDAR_ID,
      eventId: temporaryEventId,
    });
    temporaryEventId = undefined;

    stage = 'refresh-token validation';
    oauthClient.setCredentials({ refresh_token: issuedRefreshToken });
    await oauthClient.refreshAccessToken();

    stage = 'test-token revocation';
    await oauthClient.revokeToken(refreshToken);
    refreshToken = undefined;

    return jsonResponse(200, {
      status: 'validated',
      scope: CALENDAR_SCOPE,
      eventCreatedReadAndDeleted: true,
      eventWasTransparent: true,
      refreshTokenValidatedAndRevoked: true,
      tokensPersisted: false,
    });
  } catch {
    if (temporaryEventId) {
      try {
        await calendar.events.delete({
          calendarId: env.GOOGLE_TEST_CALENDAR_ID,
          eventId: temporaryEventId,
        });
      } catch {
        cleanupFailures.push('event');
      }
    }
    if (refreshToken) {
      try {
        await oauthClient.revokeToken(refreshToken);
      } catch {
        cleanupFailures.push('token');
      }
    }

    console.error(`Google OAuth validation failed during ${stage}.`);
    return jsonResponse(502, {
      error: `Google OAuth validation failed during ${stage}.`,
      cleanupFailures,
      manualCleanupMayBeRequired: cleanupFailures.length > 0,
      tokensPersisted: false,
    });
  }
};

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'GET') {
      return new Response('Method not allowed', {
        status: 405,
        headers: { Allow: 'GET' },
      });
    }
    if (url.pathname === '/oauth/start') {
      return beginAuthorization(url, env);
    }
    if (url.pathname === '/oauth/callback') {
      return completeAuthorization(url, env);
    }
    return new Response('Not found', { status: 404 });
  },
};

export default worker;
