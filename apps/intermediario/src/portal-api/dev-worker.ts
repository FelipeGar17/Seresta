import { handlePortalApiRequest } from './router.js';
import type { PortalEnv } from './types.js';

interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface PortalDevEnv extends PortalEnv {
  ASSETS?: AssetsBinding;
}

/**
 * Worker dedicado para desarrollo/previsualización local del Carril B
 * sin tocar `apps/intermediario/src/index.ts` mientras el Carril A trabaja allí.
 * Enruta `/api/*` a la API del portal y delega archivos estáticos a `ASSETS` si existe.
 */
const portalDevWorker = {
  async fetch(request: Request, env: PortalDevEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handlePortalApiRequest(request, env);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response(
      'Seresta Portal API activa. Abre el frontend de Vite (puerto 5173) o compila portal/dist.',
      { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
    );
  },
};

export default portalDevWorker;
