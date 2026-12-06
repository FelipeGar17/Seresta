import http from 'node:http';
import {
  createGoogleCalendarOAuthClient,
  GOOGLE_CALENDAR_REDIRECT_URI,
  GOOGLE_CALENDAR_SCOPES,
  resolveGoogleCalendarAuthPaths,
  saveGoogleCalendarTokens,
} from './google-calendar-auth.js';

const authPaths = resolveGoogleCalendarAuthPaths();
const client = await createGoogleCalendarOAuthClient(authPaths);
const authorizationUrl = client.generateAuthUrl({
  access_type: 'offline',
  prompt: 'consent',
  scope: GOOGLE_CALENDAR_SCOPES,
});
const redirect = new URL(GOOGLE_CALENDAR_REDIRECT_URI);
let completed = false;

const htmlPage = (options: { ok: boolean; title: string; message: string; detail?: string }): string => {
  const accent = options.ok ? '#2bb673' : '#dc2626';
  const icon = options.ok ? '✓' : '!';
  const detailHtml = options.detail
    ? `<p style="margin:12px 0 0;color:#6b7280;font-size:14px;">${options.detail}</p>`
    : '';
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${options.title} · Seresta</title>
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
    <h1>${options.title}</h1>
    <p>${options.message}</p>
    ${detailHtml}
    <p class="hint">Ya puedes cerrar esta pestaña y volver a Seresta.</p>
  </main>
  <script>setTimeout(function(){try{window.close()}catch(e){}},3000);</script>
</body>
</html>`;
};

const sendHtml = (response: http.ServerResponse, status: number, html: string): void => {
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(html);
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
    completed = false;
    sendHtml(response, 400, htmlPage({
      ok: false,
      title: 'Autorización cancelada',
      message: 'No se completó la autorización de Google Calendar.',
      detail: 'Si fue un error, vuelve a iniciar el proceso desde Seresta.',
    }));
    server.close();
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
    return;
  }

  try {
    const { tokens } = await client.getToken(authorizationCode);
    await saveGoogleCalendarTokens(tokens, authPaths);
    completed = true;
    sendHtml(response, 200, htmlPage({
      ok: true,
      title: 'Autorización completada',
      message: 'Tu cuenta de Google Calendar quedó conectada correctamente.',
      detail: 'Seresta ya puede crear y gestionar los calendarios y las citas de tu negocio.',
    }));
    console.log(`Tokens guardados localmente en ${authPaths.tokenPath}.`);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    sendHtml(response, 500, htmlPage({
      ok: false,
      title: 'No se pudo completar la autorización',
      message: 'Ocurrió un problema al guardar la conexión con Google Calendar.',
      detail: 'Intenta nuevamente desde Seresta. Si el problema continúa, revisa la configuración de Google Cloud.',
    }));
    console.error(`Error al obtener los tokens de Google: ${detail}`);
  } finally {
    server.close();
  }
});

server.listen(Number(redirect.port), '127.0.0.1', () => {
  console.log('Abre esta URL y autoriza el acceso al calendario:\n');
  console.log(authorizationUrl);
});

server.on('close', () => {
  if (!completed) process.exitCode = 1;
});
