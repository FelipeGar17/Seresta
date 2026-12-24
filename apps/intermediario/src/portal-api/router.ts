import { getPublicCatalogPayload } from './catalog-api.js';
import {
  buildSessionClearCookie,
  buildSessionSetCookie,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
} from './crypto-auth.js';
import { runPublicDemoChatTurn } from './demo-simulator.js';
import {
  D1OwnerStore,
  isSerestaModality,
  PortalAuthError,
} from './owner-store.js';
import {
  D1PortalBusinessStore,
  PortalBusinessError,
} from './portal-business-store.js';
import type { OwnerProfile, PortalEnv } from './types.js';

const MAX_PORTAL_JSON_BYTES = 256 * 1024;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const buildCorsHeaders = (
  request: Request,
  env: PortalEnv,
): Record<string, string> => {
  const origin = request.headers.get('origin');
  if (!origin) return {};

  const allowedOrigins = new Set<string>();
  if (env.PORTAL_BASE_URL) {
    try {
      allowedOrigins.add(new URL(env.PORTAL_BASE_URL).origin);
    } catch {
      // Ignorar URL mal formada
    }
  }
  if (
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:')
  ) {
    allowedOrigins.add(origin);
  }

  if (!allowedOrigins.has(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
};

const json = (
  status: number,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });

const readJsonBody = async (
  request: Request,
): Promise<Record<string, unknown>> => {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_PORTAL_JSON_BYTES) {
    throw new PortalAuthError('invalid-input', 'El cuerpo de la solicitud es demasiado grande.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new PortalAuthError('invalid-input', 'Formato JSON inválido.');
  }
  if (!isRecord(parsed)) {
    throw new PortalAuthError('invalid-input', 'El cuerpo JSON debe ser un objeto.');
  }
  return parsed;
};

const isSecureRequest = (request: Request): boolean => {
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return false;
  }
};

export const handlePortalApiRequest = async (
  request: Request,
  env: PortalEnv,
): Promise<Response> => {
  const corsHeaders = buildCorsHeaders(request, env);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  const url = new URL(request.url);
  const path = url.pathname;

  if (path === '/api/catalog/profiles' && request.method === 'GET') {
    return json(200, { catalog: getPublicCatalogPayload() }, corsHeaders);
  }

  if (path === '/api/demo/chat' && request.method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const rawHistory = Array.isArray(body.history) ? body.history : [];
      const history = rawHistory
        .filter(
          (entry): entry is { role: 'user'; text: string } =>
            isRecord(entry) &&
            entry.role === 'user' &&
            typeof entry.text === 'string',
        )
        .map((entry) => ({ role: 'user' as const, text: entry.text }));

      const turn = await runPublicDemoChatTurn({
        businessType:
          typeof body.businessType === 'string' ? body.businessType : undefined,
        history,
        message: typeof body.message === 'string' ? body.message : '',
      });
      return json(200, { turn }, corsHeaders);
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : 'No se pudo procesar el mensaje de prueba.';
      return json(400, { error: msg }, corsHeaders);
    }
  }

  if (!env.PORTAL_SESSION_SECRET || env.PORTAL_SESSION_SECRET.trim().length < 16) {
    return json(
      503,
      { error: 'La configuración de sesión del portal no está lista.' },
      corsHeaders,
    );
  }

  const ownerStore = new D1OwnerStore(env.DB, env.PORTAL_SESSION_SECRET);
  const businessStore = new D1PortalBusinessStore(
    env.DB,
    env.CENTRAL_WHATSAPP_PUBLIC_NUMBER,
  );
  const secureOrigin = isSecureRequest(request);

  try {
    if (path === '/api/auth/register' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const preferredModality = isSerestaModality(body.preferredModality)
        ? body.preferredModality
        : 'intermediaria';

      const { owner, sessionToken } = await ownerStore.registerOwner({
        email: typeof body.email === 'string' ? body.email : '',
        password: typeof body.password === 'string' ? body.password : '',
        displayName:
          typeof body.displayName === 'string' ? body.displayName : '',
        ...(typeof body.phoneE164 === 'string'
          ? { phoneE164: body.phoneE164 }
          : {}),
        preferredModality,
      });

      return json(
        201,
        { owner },
        {
          ...corsHeaders,
          'Set-Cookie': buildSessionSetCookie(sessionToken, secureOrigin),
        },
      );
    }

    if (path === '/api/auth/login' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const { owner, sessionToken } = await ownerStore.loginOwner({
        email: typeof body.email === 'string' ? body.email : '',
        password: typeof body.password === 'string' ? body.password : '',
      });

      return json(
        200,
        { owner },
        {
          ...corsHeaders,
          'Set-Cookie': buildSessionSetCookie(sessionToken, secureOrigin),
        },
      );
    }

    if (path === '/api/auth/logout' && request.method === 'POST') {
      const rawCookie = parseCookieHeader(
        request.headers.get('cookie'),
        SESSION_COOKIE_NAME,
      );
      await ownerStore.revokeSessionToken(rawCookie);
      return json(
        200,
        { loggedOut: true },
        {
          ...corsHeaders,
          'Set-Cookie': buildSessionClearCookie(secureOrigin),
        },
      );
    }

    if (path === '/api/auth/session' && request.method === 'GET') {
      const rawCookie = parseCookieHeader(
        request.headers.get('cookie'),
        SESSION_COOKIE_NAME,
      );
      const owner = await ownerStore.authenticateSessionToken(rawCookie);
      if (!owner) {
        return json(200, { authenticated: false, owner: null }, corsHeaders);
      }
      const businessView = await businessStore.getByOwnerId(owner.ownerId);
      return json(
        200,
        {
          authenticated: true,
          owner,
          intermediariaBusiness: businessView,
        },
        corsHeaders,
      );
    }

    // A partir de aquí todas las rutas exigen propietario autenticado.
    const requireAuthenticatedOwner = async (): Promise<OwnerProfile> => {
      const rawCookie = parseCookieHeader(
        request.headers.get('cookie'),
        SESSION_COOKIE_NAME,
      );
      const owner = await ownerStore.authenticateSessionToken(rawCookie);
      if (!owner) {
        throw new PortalAuthError(
          'unauthorized',
          'Tu sesión expiró o no has iniciado sesión.',
        );
      }
      return owner;
    };

    if (path === '/api/account/modality' && request.method === 'PUT') {
      const owner = await requireAuthenticatedOwner();
      const body = await readJsonBody(request);
      if (!isSerestaModality(body.modality)) {
        throw new PortalAuthError(
          'invalid-input',
          'Modalidad desconocida. Usa local, intermediaria o seresta.',
        );
      }
      const updatedOwner = await ownerStore.setPreferredModality(
        owner.ownerId,
        body.modality,
      );
      return json(200, { owner: updatedOwner }, corsHeaders);
    }

    if (path === '/api/intermediaria/business' && request.method === 'GET') {
      const owner = await requireAuthenticatedOwner();
      const businessView = await businessStore.getByOwnerId(owner.ownerId);
      return json(200, { businessView }, corsHeaders);
    }

    if (path === '/api/intermediaria/business' && request.method === 'PUT') {
      const owner = await requireAuthenticatedOwner();
      const body = await readJsonBody(request);
      const businessView = await businessStore.saveForOwner(owner.ownerId, {
        city: typeof body.city === 'string' ? body.city : '',
        ...(typeof body.active === 'boolean' ? { active: body.active } : {}),
        ...(typeof body.routingCode === 'string'
          ? { routingCode: body.routingCode }
          : {}),
        config: body.config,
      });

      await ownerStore.upsertModalityEnrollment(
        owner.ownerId,
        'intermediaria',
        businessView.active ? 'active' : 'paused',
        'starter',
        { businessId: businessView.businessId },
      );

      return json(200, { businessView }, corsHeaders);
    }

    const staffStatusMatch = /^\/api\/intermediaria\/staff\/([^/]+)\/status$/u.exec(
      path,
    );
    if (staffStatusMatch && request.method === 'POST') {
      const owner = await requireAuthenticatedOwner();
      const staffId = decodeURIComponent(staffStatusMatch[1] ?? '');
      const body = await readJsonBody(request);
      if (typeof body.active !== 'boolean') {
        throw new PortalBusinessError(
          'validation-error',
          'El campo "active" debe ser booleano.',
          'active',
        );
      }
      const businessView = await businessStore.setStaffActiveState(
        owner.ownerId,
        staffId,
        body.active,
      );
      return json(200, { businessView }, corsHeaders);
    }

    const staffDeleteMatch = /^\/api\/intermediaria\/staff\/([^/]+)$/u.exec(
      path,
    );
    if (staffDeleteMatch && request.method === 'DELETE') {
      const owner = await requireAuthenticatedOwner();
      const staffId = decodeURIComponent(staffDeleteMatch[1] ?? '');
      const body = await readJsonBody(request);
      const result = await businessStore.deleteStaffPermanently(
        owner.ownerId,
        staffId,
        {
          confirmIrreversibleRemoval: body.confirmIrreversibleRemoval === true,
          deleteGoogleCalendarPermanently:
            body.deleteGoogleCalendarPermanently === true,
        },
      );
      return json(200, result, corsHeaders);
    }

    return json(404, { error: 'Ruta del portal no encontrada.' }, corsHeaders);
  } catch (error) {
    if (error instanceof PortalAuthError) {
      const statusByCode: Record<PortalAuthError['code'], number> = {
        'invalid-input': 400,
        'email-already-registered': 409,
        'invalid-credentials': 401,
        unauthorized: 401,
      };
      return json(
        statusByCode[error.code],
        { error: error.message, code: error.code },
        corsHeaders,
      );
    }

    if (error instanceof PortalBusinessError) {
      const statusByCode: Record<PortalBusinessError['code'], number> = {
        'validation-error': 400,
        'forbidden-business': 403,
        'routing-code-conflict': 409,
        'not-found': 404,
        'staff-has-future-appointments': 409,
        'confirmation-required': 400,
      };
      return json(
        statusByCode[error.code],
        {
          error: error.message,
          code: error.code,
          ...(error.field ? { field: error.field } : {}),
          ...(error.details ? { details: error.details } : {}),
        },
        corsHeaders,
      );
    }

    const detail = error instanceof Error ? error.message : String(error);
    console.error(`Portal API internal error: ${detail}`);
    return json(
      500,
      { error: 'Ocurrió un error interno al procesar la solicitud.' },
      corsHeaders,
    );
  }
};
