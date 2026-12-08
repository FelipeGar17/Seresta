import http from 'node:http';
import { randomBytes } from 'node:crypto';
import type { Auth } from 'googleapis';
import type { CodeChallengeMethod } from 'google-auth-library';
import {
  GOOGLE_CALENDAR_REDIRECT_URI,
  GOOGLE_CALENDAR_SCOPES,
  saveGoogleCalendarTokens,
  createFileGoogleCalendarTokenStore,
  type GoogleCalendarAuthPaths,
  type GoogleCalendarTokenStore,
  resolveGoogleCalendarAuthPaths,
} from './google-calendar-auth.js';

export interface LoopbackAuthorizeOptions {
  auth: Auth.OAuth2Client;
  paths?: GoogleCalendarAuthPaths;
  tokenStore?: GoogleCalendarTokenStore;
  openUrl: (url: string) => Promise<void> | void;
  timeoutMs?: number;
  onListening?: (url: string) => void;
}

export interface LoopbackAuthorizeResult {
  ok: true;
  tokenPath: string;
}

function createState(): string {
  return randomBytes(24).toString('base64url');
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function htmlPage(options: { ok: boolean; title: string; message: string; detail?: string }): string {
  const accent = options.ok ? '#2bb673' : '#dc2626';
  const icon = options.ok ? '✓' : '!';
  const detailHtml = options.detail
    ? `<p style="margin:12px 0 0;color:#6b7280;font-size:14px;">${escapeHtml(options.detail)}</p>`
    : '';
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(options.title)} · Seresta</title>
  <style>
    body{margin:0;font-family:"Segoe UI",system-ui,-apple-system,sans-serif;background:#f5f3ff;color:#1e1b4b;min-height:100vh;display:grid;place-items:center;padding:24px}
    .card{max-width:520px;width:100%;background:#fff;border:1px solid #ddd6fe;border-top:4px solid ${accent};border-radius:12px;padding:28px;box-shadow:0 10px 30px rgba(30,27,75,.08);text-align:center}
    .icon{width:56px;height:56px;border-radius:50%;margin:0 auto 14px;display:grid;place-items:center;background:${accent};color:#fff;font-size:28px;font-weight:700}
    h1{margin:0 0 8px;font-size:22px}
    p{margin:0;color:#374151;line-height:1.5}
    .hint{margin-top:16px;color:#4b5563;font-size:14px}
  </style>
</head>
<body>
  <main class="card">
    <div class="icon">${icon}</div>
    <h1>${escapeHtml(options.title)}</h1>
    <p>${escapeHtml(options.message)}</p>
    ${detailHtml}
    <p class="hint">Ya puedes cerrar esta pestaña y volver a Seresta.</p>
  </main>
  <script>setTimeout(function(){try{window.close()}catch(e){}},3000);</script>
</body>
</html>`;
}

function sendHtml(response: http.ServerResponse, status: number, html: string): void {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(html);
}

export async function authorizeGoogleCalendarWithLoopback(
  options: LoopbackAuthorizeOptions,
): Promise<LoopbackAuthorizeResult> {
  const paths = options.paths ?? resolveGoogleCalendarAuthPaths();
  const tokenStore = options.tokenStore ?? createFileGoogleCalendarTokenStore(paths);
  const redirect = new URL(GOOGLE_CALENDAR_REDIRECT_URI);
  const timeoutMs = options.timeoutMs ?? 5 * 60 * 1000;
  const state = createState();
  const codeVerifier = await options.auth.generateCodeVerifierAsync();

  let settled = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;

  return await new Promise<LoopbackAuthorizeResult>((resolve, reject) => {
    const finish = (error?: unknown, result?: LoopbackAuthorizeResult): void => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      server.close(() => {
        // ignore close errors
      });
      if (error) reject(error instanceof Error ? error : new Error(String(error)));
      else resolve(result!);
    };

    const server = http.createServer(async (request, response) => {
      const url = new URL(request.url ?? '/', GOOGLE_CALENDAR_REDIRECT_URI);
      if (url.pathname !== redirect.pathname) {
        sendHtml(response, 404, htmlPage({
          ok: false,
          title: 'Página no encontrada',
          message: 'Esta dirección no corresponde a la autorización de Google Calendar.',
        }));
        return;
      }

      const oauthError = url.searchParams.get('error');
      if (oauthError) {
        sendHtml(response, 400, htmlPage({
          ok: false,
          title: 'Autorización cancelada',
          message: 'No se completó la autorización de Google Calendar.',
          detail: 'Si fue un error, vuelve a iniciar el proceso desde Seresta.',
        }));
        finish(new Error(`Autorización cancelada: ${oauthError}`));
        return;
      }

      const returnedState = url.searchParams.get('state');
      if (!returnedState || returnedState !== state) {
        sendHtml(response, 400, htmlPage({
          ok: false,
          title: 'Solicitud inválida',
          message: 'La respuesta de autorización no coincide con la solicitud actual.',
          detail: 'Vuelve a iniciar la autorización desde Seresta.',
        }));
        finish(new Error('El estado OAuth no coincide (posible sesión expirada o solicitud inválida).'));
        return;
      }

      const authorizationCode = url.searchParams.get('code');
      if (!authorizationCode) {
        sendHtml(response, 400, htmlPage({
          ok: false,
          title: 'Falta información',
          message: 'No se recibió el código de autorización de Google.',
          detail: 'Vuelve a intentar la autorización desde Seresta.',
        }));
        finish(new Error('Falta el código de autorización.'));
        return;
      }

      try {
        const { tokens } = await options.auth.getToken({
          code: authorizationCode,
          codeVerifier: codeVerifier.codeVerifier,
        });
        await tokenStore.save(tokens);
        sendHtml(response, 200, htmlPage({
          ok: true,
          title: 'Autorización completada',
          message: 'Tu cuenta de Google Calendar quedó conectada correctamente.',
          detail: 'Seresta ya puede crear y gestionar los calendarios y las citas de tu negocio.',
        }));
        finish(undefined, { ok: true, tokenPath: paths.tokenPath });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        sendHtml(response, 500, htmlPage({
          ok: false,
          title: 'No se pudo completar la autorización',
          message: 'Ocurrió un problema al guardar la conexión con Google Calendar.',
          detail: 'Intenta nuevamente desde Seresta. Si el problema continúa, revisa la configuración de Google Cloud.',
        }));
        finish(new Error(`No se pudo completar la autorización de Google: ${detail}`));
      }
    });

    server.on('error', (error) => {
      finish(new Error(`No se pudo iniciar el servidor local de autorización: ${error.message}`));
    });

    server.listen(Number(redirect.port), redirect.hostname, () => {
      timeout = setTimeout(() => {
        finish(new Error('La autorización de Google expiró. Vuelve a intentarlo.'));
      }, timeoutMs);
      timeout.unref?.();

      const consentUrl = options.auth.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        scope: GOOGLE_CALENDAR_SCOPES,
        include_granted_scopes: true,
        state,
        code_challenge: codeVerifier.codeChallenge,
        code_challenge_method: 'S256' as CodeChallengeMethod,
      });

      options.onListening?.(consentUrl);
      Promise.resolve(options.openUrl(consentUrl)).catch((error) => {
        finish(error);
      });
    });
  });
}
