const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const KEY_BITS = 256;
export const SESSION_COOKIE_NAME = 'seresta_owner_session';
export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

const encoder = new TextEncoder();

export const bytesToBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/u, '');

export const base64UrlToBytes = (encoded: string): Uint8Array | null => {
  if (!/^[A-Za-z0-9_-]+$/u.test(encoded)) return null;
  const padded = encoded
    .replaceAll('-', '+')
    .replaceAll('_', '/')
    .padEnd(Math.ceil(encoded.length / 4) * 4, '=');
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
};

export const constantTimeEqualBytes = (
  left: Uint8Array,
  right: Uint8Array,
): boolean => {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left[i] ^ right[i];
  }
  return diff === 0;
};

export const sha256Hex = async (input: string): Promise<string> => {
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', encoder.encode(input)),
  );
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
};

const derivePasswordBytes = async (
  password: string,
  salt: Uint8Array,
): Promise<Uint8Array> => {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const saltBuffer = new ArrayBuffer(salt.byteLength);
  new Uint8Array(saltBuffer).set(salt);
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltBuffer,
      iterations: PBKDF2_ITERATIONS,
    },
    keyMaterial,
    KEY_BITS,
  );
  return new Uint8Array(bits);
};

export const hashPassword = async (
  password: string,
): Promise<{ passwordHash: string; passwordSalt: string }> => {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const derived = await derivePasswordBytes(password, salt);
  return {
    passwordHash: bytesToBase64Url(derived),
    passwordSalt: bytesToBase64Url(salt),
  };
};

export const verifyPassword = async (
  password: string,
  storedHash: string,
  storedSalt: string,
): Promise<boolean> => {
  const salt = base64UrlToBytes(storedSalt);
  const expected = base64UrlToBytes(storedHash);
  if (!salt || !expected) return false;
  const candidate = await derivePasswordBytes(password, salt);
  return constantTimeEqualBytes(candidate, expected);
};

const signSessionId = async (
  sessionId: string,
  secret: string,
): Promise<string> => {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(sessionId)),
  );
  return bytesToBase64Url(signature);
};

export const issueSignedSessionToken = async (
  secret: string,
): Promise<{ rawToken: string; sessionIdHash: string }> => {
  if (secret.trim().length < 16) {
    throw new Error('PORTAL_SESSION_SECRET must have at least 16 characters');
  }
  const sessionId = bytesToBase64Url(
    crypto.getRandomValues(new Uint8Array(32)),
  );
  const signature = await signSessionId(sessionId, secret);
  return {
    rawToken: `${sessionId}.${signature}`,
    sessionIdHash: await sha256Hex(sessionId),
  };
};

export const verifySignedSessionToken = async (
  rawToken: string,
  secret: string,
): Promise<string | null> => {
  if (secret.trim().length < 16) return null;
  const parts = rawToken.split('.');
  if (parts.length !== 2) return null;
  const [sessionId, providedSig] = parts;
  if (!sessionId || !providedSig) return null;

  const providedBytes = base64UrlToBytes(providedSig);
  const expectedSig = await signSessionId(sessionId, secret);
  const expectedBytes = base64UrlToBytes(expectedSig);
  if (!providedBytes || !expectedBytes) return null;
  if (!constantTimeEqualBytes(providedBytes, expectedBytes)) return null;

  return sha256Hex(sessionId);
};

export const parseCookieHeader = (
  cookieHeader: string | null,
  cookieName: string,
): string | null => {
  if (!cookieHeader) return null;
  for (const segment of cookieHeader.split(';')) {
    const eqIndex = segment.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = segment.slice(0, eqIndex).trim();
    if (name === cookieName) {
      return decodeURIComponent(segment.slice(eqIndex + 1).trim());
    }
  }
  return null;
};

export const buildSessionSetCookie = (
  rawToken: string,
  isSecureOrigin: boolean,
  maxAgeSeconds = Math.floor(SESSION_TTL_MS / 1000),
): string => {
  const attributes = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isSecureOrigin) {
    attributes.push('Secure');
  }
  return attributes.join('; ');
};

export const buildSessionClearCookie = (isSecureOrigin: boolean): string =>
  buildSessionSetCookie('', isSecureOrigin, 0);
