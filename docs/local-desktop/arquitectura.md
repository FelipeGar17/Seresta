# Arquitectura (Seresta Local - escritorio)

## Capas

- `src/core/`: dominio y reglas (NLP, conversacion, reservas, agenda, contratos de almacenamiento/mensajeria). No importa Electron, WhatsApp, `googleapis`, SQLite concreto ni rutas del SO.
- `src/connectors/`: adaptadores externos (WhatsApp Web/`whatsapp-web.js`, Google Calendar OAuth/API). Reciben configuracion/rutas por opciones cuando aplica.
- `src/config/`: carga y validacion de `negocio.json` (reutilizable por CLI y futura UI).
- `src/runtime/`: composicion reutilizable del runtime Local (`createLocalRuntime`) con ciclo de vida `start/stop`, rutas inyectables y eventos de estado. No contiene logica de negocio.
- `src/index.ts`: adaptador CLI; conserva valores por defecto y comportamiento observable (`npm start/dev`), delegando en `createLocalRuntime`.
- `src/desktop/` (Fase 2, base): shell Electron (`main/preload/renderer`) sin logica de negocio. El proceso principal controla el runtime (`createLocalRuntime` o modo simulado para dev/smoke), expone IPC de lista blanca y muestra estado en UI. Ver `adr-001-runtime-en-proceso-principal.md` y `seguridad-ipc.md`.

## Composicion del runtime (Fase 1)

`createLocalRuntime(options)`:

1. Resuelve `AppPaths` (defaults compatibles con el modo CLI actual).
2. Carga y valida configuracion de negocio (`config-ok`).
3. Crea conector Calendar, realiza comprobacion inicial (`calendar-ok`).
4. Abre almacenamiento SQLite, ejecuta purgas/recuperacion inicial.
5. Crea coordinador, procesador de bandeja y conector WhatsApp con callbacks.
6. Inicia WhatsApp; en `ready` recupera bandeja/conversaciones y emite `ready`.
7. Programa mantenimiento periodico (drenaje de cola, expiracion de conversaciones, purga de pendientes).
8. `stop(reason)` detiene temporizador, cierra WhatsApp, espera trabajo en curso y cierra SQLite (`stopping`/`stopped`).

## Escritorio Fase 3 (QR, estado y diagnostico)

- `src/desktop/main/desktop-runtime-service.ts`: servicio de estado del escritorio (main). Consume eventos del runtime, mantiene snapshot global/por componente, genera QR en memoria (`qr.ts`), gestiona acciones (reintentar, guia de reautorizacion Calendar) y alimenta diagnostico.
- `src/desktop/main/qr.ts`: conversión string QR -> data URL (sin persistencia/logs).
- `src/desktop/main/diagnostics.ts`: eventos/instantaneas sanitizadas para visor y exportación (sin datos de clientes/tokens/telefonos).
- `src/desktop/shared/ipc.ts` + `preload.cjs`: contrato IPC único y API mínima segura (`window.seresta`).
- `src/desktop/renderer/*`: UI modular en Preact + TypeScript estricto empaquetada localmente con `esbuild` (`renderer.js` + `renderer.css`, CSP estricta `'self'`, sin lógica de negocio). Organizada en menú lateral de 5 vistas (`DashboardView`, `BarbersView`, `ConnectionsView`, `ConfigView`, `HelpView`), componentes reutilizables (`Sidebar`, `HoursEditor`, `QrBanner`), avisos emergentes (`notify.ts` con Notyf + SweetAlert2) y modelo inmutable tipado (`config-model.ts`). Ver `adr-002-ui-preact-esbuild.md`.

Detalle de archivos: `fase-3-archivos-y-modulos.md`.

## Eventos

`config-ok`, `calendar-ok`, `qr`, `ready`, `disconnected`, `error` (con `fatal?: boolean`), `started`, `stopping`, `stopped`.

## Inyeccion para pruebas

`deps` permite sustituir carga de configuracion, creacion de Calendar, apertura de almacenamiento y creacion de WhatsApp (dobles, sin servicios reales), manteniendo el mismo ciclo de vida.
