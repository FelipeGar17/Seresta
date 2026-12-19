# Seresta — asistente de citas por WhatsApp

Seresta es una aplicación TypeScript que gestiona conversaciones de citas,
consulta disponibilidad y sincroniza reservas con Google Calendar.

## Productos y estado

- **Seresta Local (implementado):** runtime en el computador del negocio,
  WhatsApp Web mediante `whatsapp-web.js` y `LocalAuth`, configuración local y
  persistencia SQLite. Debe conservar su comportamiento.
- **Seresta Intermediario (en planificación):** un número central de WhatsApp Business para atender clientes de distintos locales, con resolución de negocio y calendarios por trabajador. El plan de fases y decisiones está en
  [PLAN_TRABAJO_SERESTA_INTERMEDIARIO.md](./PLAN_TRABAJO_SERESTA_INTERMEDIARIO.md).
  Meta aprobó la verificación del negocio y el número dedicado ya fue vinculado;
  el callback de staging quedó configurado y Meta confirmó la suscripción al
  webhook `messages`. El Worker valida la firma, reconoce texto entrante en
  memoria y deduplica IDs, pero no almacena cuerpos/contactos ni reenvía eventos
  al motor desde el runtime desplegado. Hay pruebas sintéticas del contrato del
  coordinador y un prototipo local aislado del resolver por código, nombre,
  ciudad y último local recordado. El repositorio D1 y su migración de memoria
  se probaron solo en D1 local; no están conectados al Worker, y la base remota
  conserva únicamente la tabla de deduplicación. Un procesador aislado con
  fixtures ya recorre resolver → coordinador → calendario en memoria, pero el
  Worker no lo invoca y no hay un procesador desplegado. La prueba exitosa de
  Meta fue un evento sintético de estado `delivered`, no una conversación real.
  mTLS permanece desactivado. El método de pago fue añadido, pero Meta aún pide
  la plantilla `hello_world` para su prueba de envío; no se ha enviado ningún
  mensaje real. El adaptador completo de Business API y el portal alojado aún
  no están implementados.
  Antes de continuar la integración, se revisará el plan de experiencia por
  WhatsApp (incluidos MCP, Flows y mensajes interactivos) sin confundir el MVP
  intermediario con el producto futuro de números propios.
- **Seresta con el número de cada negocio:** posibilidad futura, fuera del
  alcance actual.

La guía de trabajo para Meta y WhatsApp Flows está en
[.github/skills/meta-whatsapp-business/SKILL.md](./.github/skills/meta-whatsapp-business/SKILL.md).

### Estado de la prueba de webhook de staging

- Worker: `https://seresta-webhook-staging.iqdevtech.workers.dev`.
- D1 remota dedicada: migración inicial aplicada con la tabla vacía
  `webhook_messages`; no se importaron datos locales ni mensajes de prueba.
- Meta verificó y suscribió el callback al campo `messages`.
- El 17/nov Meta confirmó una prueba sintética del campo; el ejemplo era un
  estado `delivered`. El Worker solo cuenta estados, no los almacena ni los
  reconcilia con mensajes enviados.
- El parser de staging reconoce mensajes de texto y `from_user_id` en memoria.
  D1 sigue guardando exclusivamente el ID de mensaje entrante y su fecha; el
  texto y el identificador de contacto no se persisten ni llegan al núcleo.
- Una fixture sintética pasa por el adaptador y se transforma al contrato
  `IncomingConversationMessage`; el test la entrega a `ConversationCoordinator`
  con un negocio validado y `MemoryConversationStore`. Esto valida el límite
  compartido, no el runtime desplegado ni el enrutamiento multi-local.
- `business-resolver.ts` tiene pruebas sintéticas para código público, búsqueda
  exacta por nombre, ambigüedad por ciudad, conflicto de selección y sugerencia
  del último local por 30 días. El adaptador quita el código de enrutamiento
  antes de pasar el texto al coordinador.
- `last-business-store.ts` guarda solo una clave seudonimizada HMAC, `businessId`
  y fechas. La migración `0002_last_business_memory.sql` se aplicó y verificó
  únicamente en D1 local; la tabla está vacía. No se aplicó a la D1 remota ni
  está conectada al Worker. No hay remitentes reales persistidos.
- `intermediary-processor.ts` tiene pruebas sintéticas para que un código de
  local llegue al coordinador compartido, confirme una reserva con el calendario
  en memoria y actualice el recuerdo solo tras la confirmación. Las selecciones
  pendientes regresan como resultados estructurados; aún no hay mensajes de
  selección ni entrega saliente de WhatsApp.
- mTLS está desactivado; la autenticación del POST usa
  `X-Hub-Signature-256` y el App Secret almacenado como secreto del Worker.
- No se debe probar con clientes reales. El método de pago ya fue añadido, pero
  la plantilla `hello_world` está pendiente y ningún mensaje se ha enviado.
- La URL usa un subdominio `workers.dev` heredado de la cuenta Cloudflare; esto
  no representa la marca actual **iQFeeDex** ni requiere mover el webhook dentro
  del Worker del sitio.

No usar `package.json`, una variable global ni el `businessId` para escoger
silenciosamente entre productos. Local e Intermediario necesitan composiciones
separadas; no deben compartir por accidente credenciales, sesiones, datos o
configuración de negocio.

## Mapa del proyecto

### Punto de entrada y conectores (Seresta Local — `apps/local/`)

- [`apps/local/src/index.ts`](./apps/local/src/index.ts): composición del runtime Local; carga
  configuración, inicia Google Calendar/SQLite/WhatsApp Web, recupera mensajes pendientes y hace mantenimiento.
- [`packages/core/src/config/`](./packages/core/src/config/): carga y valida la configuración del
  negocio.
- [`packages/core/src/messaging/whatsapp-connector.ts`](./packages/core/src/messaging/whatsapp-connector.ts):
  contrato neutral del conector de mensajería.
- [`apps/local/src/connectors/whatsapp/whatsapp-web-connector.ts`](./apps/local/src/connectors/whatsapp/whatsapp-web-connector.ts):
  adaptador Local de `whatsapp-web.js`, `LocalAuth`, QR y ciclo de vida.
- [`apps/local/src/connectors/google-calendar/`](./apps/local/src/connectors/google-calendar/):
  OAuth local y adaptador de Google Calendar.
- [`apps/local/src/storage/`](./apps/local/src/storage/): persistencia SQLite
  exclusiva de Seresta Local.
- [`apps/local/src/runtime/`](./apps/local/src/runtime/): composición reutilizable del runtime Local
  (`createLocalRuntime`, rutas inyectables `AppPaths` y eventos de ciclo de
  vida) compartida entre CLI y escritorio.
- [`apps/local/src/desktop/`](./apps/local/src/desktop/): aplicación de escritorio Electron para
  Seresta Local (`main/`, `preload/`, `shared/ipc.ts` y `renderer/`), sin
  lógica de negocio:
  - [`apps/local/src/desktop/renderer/`](./apps/local/src/desktop/renderer/): UI modular en Preact +
    TypeScript estricto (`tsconfig.json` propio, cero `any`) empaquetada
    localmente con `esbuild` ([`scripts/build-desktop-renderer.mjs`](./scripts/build-desktop-renderer.mjs))
    bajo CSP estricta `'self'`. Incluye menú lateral colapsable de 5 vistas
    (`Inicio`, `Barberos`, `Conexiones`, `Configuración`, `Ayuda`), avisos
    emergentes y confirmaciones (`Notyf` + `SweetAlert2`), guía contextual con
    expresiones `.webp`/`.svg`, escena `.webm` de celebración, recorrido
    interactivo paso a paso (`Driver.js`) e icono de ventana Windows
    (`seresta-app-icon.ico`).

### Núcleo conversacional y reservas (`packages/core/`)

- [`packages/core/src/conversation/coordinator.ts`](./packages/core/src/conversation/coordinator.ts):
  carga la conversación, analiza el mensaje, decide qué flujo atender y
  persiste el turno.
- [`packages/core/src/conversation/booking-flow.ts`](./packages/core/src/conversation/booking-flow.ts):
  borrador, captura de datos y confirmación de reserva.
- [`packages/core/src/conversation/availability-inquiry-flow.ts`](./packages/core/src/conversation/availability-inquiry-flow.ts):
  consulta de disponibilidad independiente, sin crear una reserva.
- [`packages/core/src/conversation/cancellation-flow.ts`](./packages/core/src/conversation/cancellation-flow.ts):
  selección y cancelación de citas confirmadas.
- [`packages/core/src/conversation/catalog-reply.ts`](./packages/core/src/conversation/catalog-reply.ts),
  [`entry-replies.ts`](./packages/core/src/conversation/entry-replies.ts),
  [`courtesy-flow.ts`](./packages/core/src/conversation/courtesy-flow.ts) y
  [`post-confirmation-flow.ts`](./packages/core/src/conversation/post-confirmation-flow.ts):
  catálogo, bienvenida/entrada, cortesía y respuesta posterior a confirmar.
- [`packages/core/src/conversation/turn-utils.ts`](./packages/core/src/conversation/turn-utils.ts):
  contexto conversacional y respuestas cortas.
- [`packages/core/src/booking/`](./packages/core/src/booking/): ingreso de la solicitud,
  resolución de servicio, validación de horarios, reglas de disponibilidad y
  agenda.
- [`packages/core/src/reservations/`](./packages/core/src/reservations/): contratos y
  repositorios de reservas en memoria (SQLite vive en [`apps/local/src/storage/`](./apps/local/src/storage/)).
- [`packages/core/src/time/business-time.ts`](./packages/core/src/time/business-time.ts): fuente
  de verdad para fecha calendario, hora, zona horaria y combinación de fecha
  con hora.

### Ruta rápida para tareas de NLP/conversación

Para ampliar vocabulario o corregir una interpretación, seguir el flujo en
este orden en vez de leer todo el proyecto:

1. **Pipeline único:** [`src/core/nlp/message-analysis.ts`](./src/core/nlp/message-analysis.ts)
   corrige la escritura una vez y comparte el resultado entre detección de
   intención y extracción de entidades.
2. **Intenciones y vocabulario:** [`synonyms.ts`](./src/core/nlp/synonyms.ts)
   contiene expresiones generales por intención;
   [`intent-detector.ts`](./src/core/nlp/intent-detector.ts) las combina con
   marcos lingüísticos, contexto de respuesta corta y evidencia de detección;
   [`intent-frames.ts`](./src/core/nlp/intent-frames.ts) reconoce estructuras
   genéricas/catalogadas; [`intent-policy.ts`](./src/core/nlp/intent-policy.ts)
   decide si aceptar, aclarar u ofrecer opciones.
3. **Normalización y errores de escritura:**
   [`normalize.ts`](./src/core/nlp/normalize.ts) distingue normalización de
   intención y de extracción;
   [`spelling-corrector.ts`](./src/core/nlp/spelling-corrector.ts) contiene
   correcciones seguras antes del análisis.
4. **Datos reconocidos:** [`entity-extractor.ts`](./src/core/nlp/entity-extractor.ts)
   extrae nombre, fecha, hora y servicio mencionado;
   [`date-parser.ts`](./src/core/nlp/date-parser.ts) interpreta fechas en
   español y usa la zona horaria indicada;
   [`service-matcher.ts`](./src/core/nlp/service-matcher.ts) compara nombres y
   alias sin elegir arbitrariamente en ambigüedades.
5. **Catálogo y reserva:** [`service-catalog.ts`](./src/core/nlp/service-catalog.ts)
   obtiene el catálogo operativo de los servicios activos configurados;
   [`src/core/booking/reservation-intake.ts`](./src/core/booking/reservation-intake.ts)
   conecta el análisis con los datos de reserva, y
   [`src/core/booking/service-resolution.ts`](./src/core/booking/service-resolution.ts)
   resuelve coincidencias contra el negocio canónico.
6. **Enrutamiento y diálogo:** verificar
   [`src/core/conversation/coordinator.ts`](./src/core/conversation/coordinator.ts)
   y solo el flujo afectado (`booking-flow`, `availability-inquiry-flow`,
   `cancellation-flow`, `catalog-reply`, etc.). Las pruebas del coordinador
   comprueban interacciones entre intenciones y estado.

Pruebas NLP en [`tests/core/nlp/`](./tests/core/nlp/), incluyendo
`intent-detector.test.ts`, `entity-extractor.test.ts`,
`date-parser.test.ts`, `service-matcher.test.ts`,
`spelling-corrector.test.ts` y `audit-regressions.test.ts`. Pruebas del diálogo
en [`tests/core/conversation/`](./tests/core/conversation/).

## Restricciones para cambios

- **Proteger Seresta Local:** no reemplazar su composición, `whatsapp-web.js`,
  `LocalAuth`, QR, `negocio.json`, persistencia SQLite ni conexión local de
  Calendar para implementar Intermediario. Todo cambio a lógica compartida
  debe conservar el comportamiento Local y agregar regresiones.
- Mantener reglas de negocio y contratos en `src/core/`. No importar allí
  `whatsapp-web.js`, SDK de Meta, `googleapis`, `better-sqlite3`, Cloudflare,
  D1 ni detalles de infraestructura. Adaptadores y composición traducen los
  sistemas externos.
- Reutilizar reglas cuando sean realmente comunes. Mantener el alta del local,
  OAuth web por negocio, resolución de tenant y políticas del número central
  fuera de los flujos Local. Evitar ramas dispersas del tipo “si es producto
  X” dentro del núcleo.
- No renombrar todos los flujos con `Wppweb` ni marcar límites solo con
  comentarios: usar contratos, carpetas, composiciones y dependencias claras.
  Nombrar por proveedor solo módulos que dependan de ese proveedor.
- El catálogo de negocio es la fuente de verdad para los servicios. No
  hardcodear barberías, peluquerías o servicios en sinónimos genéricos ni
  seleccionar un servicio ambiguo por suposición.
- Al cambiar NLP, cubrir interpretaciones **positivas, negativas, ambiguas,
  errores de escritura y mensajes con varias intenciones**. Las negaciones
  explícitas deben impedir que se active la regla positiva correspondiente.
- Las respuestas “sí/no” aisladas dependen del estado y la pregunta esperada;
  no inferir confirmación solo por palabras del historial. Preservar el paso
  doble de confirmación de una reserva.
- `detection.score` cuenta evidencia de reglas; **no es una probabilidad**.
  No presentar porcentajes de confianza sin calibración con ejemplos medidos.
- No completar datos que no se reconocieron ni redondear horarios
  silenciosamente. Tratar fecha calendario y fecha/hora como conceptos
  distintos: usar `business-time.ts` y `combineDateAndTime` para formar un
  instante; no cambiar de zona horaria manualmente.
- Mantener TypeScript estricto, ESM e imports locales con extensión `.js`.
  Evitar `any`, capturas amplias y fallos silenciosos; los errores relevantes
  deben quedar claros.
- No agregar IA generativa ni enviar conversaciones/datos de clientes a
  servicios externos. La tercera modalidad (números de negocio propios) no
  forma parte del trabajo aprobado actualmente.

## Desarrollo y validación

Requiere Node.js/npm compatibles con las dependencias del proyecto:

```powershell
npm install
npm run build
npm test
```

Para NLP o conversación, ejecutar primero el subconjunto afectado y luego la
suite completa:

```powershell
npx vitest run tests/core/nlp
npx vitest run tests/core/conversation
npm test
npm run build
git diff --check
```

No afirmar que pruebas, compilación o integraciones pasaron si no se ejecutaron.
Los cambios solo documentales no requieren build ni suite completa; comprobar
el formato del diff.

### Consolas de desarrollo

```powershell
$env:BUSINESS_CONFIG_PATH = ".\negocio.json"; npm run intent:console
$env:BUSINESS_CONFIG_PATH = ".\negocio.json"; npm run coordinator:console
```

La consola del coordinador usa adaptadores en memoria: **no** consulta el
Google Calendar real y no representa una verificación de disponibilidad de
producción.

### Escritorio (Electron, en desarrollo)

```powershell
npm run build:desktop
npx vitest run tests/local/desktop
npm run desktop:dev
```

- `npm run build:desktop` compila el proceso principal/núcleo (`tsc`), valida
  tipos estrictos del renderer (`tsc -p apps/local/src/desktop/renderer/tsconfig.json`) y
  empaqueta localmente la interfaz Preact + CSS + assets (`.webp`, `.svg`,
  `.webm`, `.ico`) en `dist/apps/local/src/desktop/renderer/` mediante
  [`scripts/build-desktop-renderer.mjs`](./scripts/build-desktop-renderer.mjs).
- `npm run desktop:dev` compila y abre la app con `SERESTA_DESKTOP_SIMULATE=1`
  (runtime simulado, sin WhatsApp/Calendar reales) para probar:
  - **Inicio (Dashboard):** estado afirmativo/negativo con mascota Seresta,
    vinculación QR, estado por servicio, 4 accesos rápidos, panel «Barberos de
    hoy» y consola técnica desplegable.
  - **Barberos y Configuración:** tarjetas de barbero plegables con foco al
    agregar, selector visual de servicios por chips, editor reutilizable de
    horarios multi-tramo (con descansos), preservación de metadatos por ID
    estable, creación de calendarios secundarios por barbero y aviso guiado
    cuando el calendario de un barbero fue eliminado o perdió acceso en Google
    (crear uno nuevo o vincular uno existente).
  - **Conexiones y Ayuda:** autorización/desconexión OAuth de Google Calendar
    en navegador del sistema, guía compañera por pantalla, recorrido iluminado
    con `Driver.js`, escena `.webm` de celebración y exportación de diagnóstico
    sanitizado.
- `npm run desktop:dev:real` usa el runtime real (requiere configuración,
  tokens y sesión válidos, y **autorización explícita**; no usar en validación
  automática).
- **Estado actual de escritorio (Fase 4):**
  - **Completado y validado:** UI modular en Preact + `esbuild` bajo CSP `'self'` (5 vistas, guía contextual, recorrido `Driver.js`, assets `.webp`/`.svg`/`.webm` e icono `.ico`); OAuth de Google Calendar en la app (`PKCE` + `state` + `safeStorage`); gestión multi-barbero con horarios multi-tramo, servicios por chips, respaldo automático de configuración (últimos 5 en `backups/`) y flujo guiado ante calendarios eliminados o sin vincular (detección en `calendars.get` + `calendarList`, filtrado de papelera/solo lectura, auto-despliegue con acciones «Crear uno nuevo» / «Vincular existente» y bloqueo de inicio con «Revisar calendarios»).
  - **Pendiente:** prueba manual end-to-end de cancelación por WhatsApp de una cita confirmada después de reemplazar un calendario eliminado (Prueba 4) y caso opcional `invalid_grant`; migración/copias de seguridad en `userData` y esquema SQLite multi-barbero (Fase 5); empaquetado NSIS, bandeja del sistema y actualizaciones (Fase 6).
- Plan y arquitectura de escritorio:
  [`docs/PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md`](./docs/PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md)
  y [`docs/local-desktop/`](./docs/local-desktop/) (ver
  [`adr-002-ui-preact-esbuild.md`](./docs/local-desktop/adr-002-ui-preact-esbuild.md)).

## Runtime local y operaciones reales

1. Configura el negocio en `negocio.json` (o indica otro archivo mediante
   `BUSINESS_CONFIG_PATH`).
2. Guarda el cliente OAuth de Google en `.google_auth/client_secret.json` y
   ejecuta `npm run calendar:auth`.
3. Inicia el runtime con `npm start`; en la primera vinculación escanea el QR
   de WhatsApp. El runtime valida la configuración, comprueba Calendar y
   recupera la bandeja antes de anunciar que está listo.

`npm start` y los comandos `npm run whatsapp:*` usan servicios/cuentas reales.
No ejecutarlos como parte de una validación automática ni en paralelo con
`tests/whatsapp-web/message-test.ts`: pueden procesar mensajes, crear o
cancelar citas. No se debe asumir que `SQLITE_DATABASE_PATH` aísla WhatsApp ni
Google Calendar.

No subir `.env`, `negocio.json` local, `.google_auth/`, `.wwebjs_auth/`,
`.wwebjs_cache/`, bases de datos, tokens, credenciales, IDs/tokens privados de
Meta ni datos de clientes. Los recursos de prueba de Meta, si se usan, deben
inyectarse como configuración local/secreto de entorno y nunca imprimirse.
Automatizar esas pruebas con mocks/fixtures; cualquier prueba autenticada debe
ser manual, autorizada y aislada.

## Documentación de producto

El alcance, casos de uso, decisiones pendientes y fases entregables de Seresta
Intermediario están en
[PLAN_TRABAJO_SERESTA_INTERMEDIARIO.md](./PLAN_TRABAJO_SERESTA_INTERMEDIARIO.md).
La prueba técnica aislada de Cloudflare de la Fase 1 está documentada en
[apps/intermediario/README.md](./apps/intermediario/README.md).
Este README describe cómo orientarse en el código existente; el plan describe
el producto alojado que todavía se debe construir.

La guía técnica del [núcleo conversacional](./docs/nucleo-conversacional/guia-tecnica.md)
resume sus flujos, contratos, responsabilidades por archivo e invariantes para
orientar cambios sin duplicar lógica.
