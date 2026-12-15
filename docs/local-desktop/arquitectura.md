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
3. Crea conector Calendar y verifica los calendarios de barberos activos. Si uno no existe o perdió acceso, emite `calendar-missing` y no inicia (`calendar-ok` solo cuando todos responden); nunca recrea calendarios por su cuenta.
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

## Calendarios por barbero y flujo guiado (Fase 4)

- `checkBarberCalendars` (conector) cruza la lista personal de la cuenta (`calendarList`) con los metadatos de cada calendario vinculado (`calendars.get` + `calendarList.get`) para barberos activos y devuelve `ok`, `missing`, `forbidden`, `unlinked` o `error`, sin modificar la configuración. Se expone por IPC (`calendar:verify`).
- `listCalendars` descarta entradas en papelera (`deleted: true`), calendarios de solo lectura (`reader`/`freeBusyReader`) y calendarios secundarios cuyo recurso `calendars.get` ya responda 404/410 o `deleted: true` durante la ventana de propagación de Google.
- La vista «Barberos» verifica al abrirse y al volver del navegador (`focus`/`visibilitychange`), despliega automáticamente las tarjetas que requieren atención y muestra un aviso por barbero con dos decisiones explícitas: «Crear uno nuevo» (`createBarberCalendarInConfig`, crea el calendario secundario, sincroniza el `calendarId` raíz si aplica y lo comparte si hay correo) o «Vincular existente» (recarga lista limpia y valida antes de guardar).
- El runtime (tanto real como simulado con `negocio.json`) impide el inicio si algún barbero activo no tiene calendario vinculado (`unlinked`/`pending-calendar`) o si su calendario devuelve 404/410/403: emite `calendar-missing`, falla el inicio con mensaje accionable y el escritorio muestra «Revisar calendarios» en el banner principal, la tarjeta de Calendar y punto de atención en el menú «Barberos». La decisión (crear, vincular o desactivar al barbero) es siempre del dueño, conforme a la política de baja segura.

## Eventos

`config-ok`, `calendar-ok`, `calendar-missing`, `qr`, `ready`, `disconnected`, `error` (con `fatal?: boolean`), `started`, `stopping`, `stopped`.

## Inyeccion para pruebas

`deps` permite sustituir carga de configuracion, creacion de Calendar, apertura de almacenamiento y creacion de WhatsApp (dobles, sin servicios reales), manteniendo el mismo ciclo de vida.
