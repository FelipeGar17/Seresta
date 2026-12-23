# Plan de trabajo: Seresta Local (instalador de escritorio con Electron)

Documento para el agente responsable de Seresta Local. Complementa
[README.md](./README.md) y [AGENTS.md](./AGENTS.md). No cubre Seresta
Intermediario (ver [PLAN_TRABAJO_SERESTA_INTERMEDIARIO.md](./PLAN_TRABAJO_SERESTA_INTERMEDIARIO.md));
no se debe modificar ese plan ni `spikes/` ni `tests/cloudflare-spike/`.

## 1. Objetivo

Entregar Seresta Local como aplicación de escritorio para Windows que:

- no requiere Node, npm ni `npm install` en el equipo del cliente;
- ofrece asistente de primera configuración, autorización de Google Calendar,
  vinculación de WhatsApp por QR, panel de estado e inicio/parada del runtime;
- guarda sus datos fuera de la carpeta de la aplicación;
- se actualiza y se respalda de forma segura.

## 2. Restricciones globales (aplican a todas las fases)

> **Handoff para el agente que inicia la Fase 4 (12/nov/2026):** incorporar
> desde el inicio la gestión de varios barberos y calendarios por persona
> descrita abajo; no implementar el asistente como si el negocio tuviera un
> único `calendarId`.

### Producto y compatibilidad
- Local debe seguir funcionando igual: `npm start`, `npm run dev`, consolas y
  pruebas actuales no se rompen. Electron es una **capa adicional**.
- Local no pide nada de Intermediario (ID de local, número central, etc.). No
  seleccionar producto con variables globales ni `package.json`; composiciones
  separadas.
- **Multibarbero para Local (decisión del 12/nov/2026):** la primera versión
  usa un WhatsApp compartido por negocio, una cuenta Gmail autorizada por el
  propietario y un calendario de Google por barbero. El cliente debe elegir
  barbero; no asignar uno arbitrariamente. Los números independientes por
  barbero quedan como posible ampliación, no como requisito de esta fase.
- Cada barbero es un recurso reservable con servicios permitidos, horarios,
  estado y calendario asociado. Se permiten citas simultáneas de barberos
  distintos, pero no solapamientos para el mismo barbero. La selección de
  barbero en la conversación requiere coordinación con el responsable del
  núcleo conversacional; este plan no autoriza modificar `src/core/nlp/` ni
  `src/core/conversation/`.
- **Baja segura:** retirar a un barbero significa desactivarlo/archivarlo y
  dejar de ofrecerlo para nuevas citas; no borrar su historial ni eliminar
  eventos de Google Calendar por una cascada local. Resolver explícitamente
  sus citas futuras antes de borrar su calendario o permitir una eliminación
  permanente. Solo permitir el borrado físico si ya no hay reservas que lo
  referencien; de lo contrario, conservar el registro archivado. Las claves
  foráneas pueden eliminar en cascada datos de configuración dependientes, pero
  deben proteger las reservas históricas y sus referencias externas.
- No tocar NLP ni flujos conversacionales (`packages/core/src/nlp/`,
  `packages/core/src/conversation/`): los trabaja otro agente.
- No eliminar ni degradar `whatsapp-web.js`, `LocalAuth` ni la bandeja SQLite.

### Modularidad
- `packages/core/src/` no importa Electron, WhatsApp, `googleapis`, SQLite ni rutas del SO.
- Electron vive en un módulo propio (`apps/local/src/desktop/` con
  `main/`, `preload/`, `renderer/`), sin lógica de negocio.
- El runtime se **reutiliza**, no se duplica: `createLocalRuntime(options)` en
  `apps/local/src/runtime/local-runtime.ts` expone `start()`/`stop()`/eventos; lo usan
  `apps/local/src/index.ts` y el escritorio.
- Rutas (config, SQLite, sesión, tokens, logs) llegan por parámetro/opciones, no
  por `process.cwd()` ni constantes dentro de conectores.
- TypeScript estricto, ESM, imports con extensión `.js`; sin `any`, capturas
  amplias ni fallos silenciosos.
- Preferir bibliotecas mantenidas y SDK oficiales; evaluar mantenimiento,
  licencia, seguridad y privacidad antes de añadir dependencias.

### Seguridad
- Electron: `contextIsolation: true`, `nodeIntegration: false`, `sandbox` en el
  renderer, CSP estricta, IPC con canales en lista blanca y validación de
  entradas, sin `remote`, sin cargar contenido remoto.
- Secretos y datos fuera del repositorio y del instalador. No subir `.env`,
  `negocio.json` real, `.google_auth/`, `.wwebjs_auth/`, `.wwebjs_cache/`,
  bases de datos, tokens ni datos de clientes.
- No registrar en logs mensajes de clientes, tokens ni teléfonos completos.

### Validación
- No ejecutar WhatsApp ni Calendar reales sin autorización explícita del
  usuario; la base SQLite aislada no aísla esos servicios.
- No ejecutar a la vez el runtime y `tests/whatsapp-web/message-test.ts`.
- Cada fase termina con `npm test`, `npm run build` y `git diff --check`
  (advertencias LF/CRLF conocidas) y una lista de pruebas manuales para el usuario.
- No afirmar que una integración funciona si no se ejecutó realmente.

### Colaboración
- Revisar `git status --short` antes de editar. No revertir, formatear ni
  limpiar cambios ajenos. No hacer commits sin pedirlo.

### Documentación (obligatoria por fase)
- Actualizar [README.md](./README.md) si cambia un comando, ruta o
  comportamiento observable.
- Mantener `docs/local-desktop/` (crear) con: arquitectura, rutas de datos,
  modelo de seguridad IPC, guía de empaquetado/firmado, guía de pruebas manuales
  y registro de decisiones (ADR cortos).
- Al cerrar cada fase, añadir un registro de avance al final de este documento.

## 3. Tecnologías y métodos recomendados (a confirmar con el usuario en Fase 0)

| Necesidad | Propuesta | Notas |
|---|---|---|
| Shell de escritorio | Electron (última estable) | Verificar versión de Node embebida frente a dependencias |
| Empaquetado/instalador | electron-builder (NSIS) o Electron Forge | Elegir uno y justificarlo (ADR) |
| Actualizaciones | electron-updater | Canal estable; verificación de firma/hash |
| Bundling del proceso principal | tsc o esbuild/tsup | Mantener ESM y strict |
| SQLite | `better-sqlite3` reconstruido para Electron (`@electron/rebuild`) o el módulo ya usado | Validar módulo nativo empaquetado (asarUnpack) |
| Chromium de WhatsApp | Puppeteer con Chromium empaquetado o Chrome del sistema | Decidir; afecta tamaño y estabilidad |
| Rutas de datos | `app.getPath('userData')` | Nunca dentro del directorio de instalación |
| UI | HTML/TS ligero (o Vite + framework pequeño) | Sin dependencias pesadas innecesarias |
| Logs | Archivo rotativo en `userData/logs` | Sin datos de clientes |
| Pruebas | Vitest/runner actual para lógica; Playwright para UI Electron | Sin WhatsApp/Calendar reales |
| Firma de código | Certificado de firma de Windows | Decisión del usuario; sin firma habrá avisos SmartScreen |

## 4. Fases (cada una es un entregable probable)

### Fase 0 · Análisis y decisiones (sin código)
**Qué se hace:** leer en orden README, AGENTS, `package.json`, `src/index.ts`,
conector de WhatsApp Web, `src/connectors/google-calendar/`, `src/config/`,
`sqlite-storage.ts`, `incoming-message-processor.ts`, `Guia de Pruebas.md`.
**Entregable:** `docs/local-desktop/00-hallazgos-y-decisiones.md` con:
acoplamientos a `cwd` (`.wwebjs_auth`, `.google_auth`, `data/appointments.sqlite`,
`negocio.json`), dependencias nativas, riesgos de empaquetado, decisiones
pendientes y plan ajustado.
**Decisiones a pedir al usuario:** herramienta de empaquetado, auto-actualización,
estrategia OAuth, firma de código, Chromium incluido o del sistema, otros SO.
**Aceptación:** el usuario aprueba hallazgos y decisiones. No hay cambios de código.

### Fase 1 · Rutas y runtime desacoplados (sin Electron)
**Qué se hace:** introducir `AppPaths`/opciones (config, base de datos, sesión
WhatsApp, directorio de autenticación de Google, logs) inyectadas; extraer
`createLocalRuntime` con `start/stop` y eventos (`qr`, `ready`, `disconnected`,
`calendar-ok`, `error`). `src/index.ts` conserva los valores por defecto actuales.
**Restricciones:** comportamiento idéntico por defecto; sin importar Electron;
`LocalAuth` recibe `dataPath` por opción; parada limpia (cierra navegador, SQLite,
temporizadores).
**Aceptación:** `npm start` y pruebas existentes intactos; pruebas nuevas de
rutas por defecto/personalizadas y de ciclo de vida con dobles (sin servicios reales).
**Documentación:** `docs/local-desktop/arquitectura.md` y rutas de datos.

### Fase 2 · Shell Electron mínimo
**Qué se hace:** proceso principal que arranca/detiene el runtime, ventana con
estado, instancia única, bandeja del sistema opcional, apertura segura de enlaces
externos.
**Restricciones:** configuración de seguridad de la sección 2; preload con API
mínima tipada; el runtime corre en el proceso principal o en un proceso hijo
(decidir y justificar, considerando que un fallo del navegador no debe cerrar la app).
**Aceptación:** `npm run desktop:dev` abre la app, muestra estado y detiene el
runtime sin procesos huérfanos (verificar Chromium). Prueba de humo con Playwright
usando un runtime simulado.
**Documentación:** modelo de seguridad IPC y comandos.

### Fase 3 · QR, estado y diagnósticos en la UI
**Qué se hace:** mostrar QR de vinculación, estado de WhatsApp/Calendar/bandeja,
errores comprensibles con acciones («reintentar», «reautorizar»), visor de logs
sin datos de clientes y exportación de diagnóstico.
**Restricciones:** el QR no se registra en logs ni disco; textos en español claros;
sin lógica de negocio en el renderer.
**Aceptación:** pruebas de la UI con estados simulados (QR, listo, desconectado,
error); prueba manual autorizada de vinculación por el usuario.

### Fase 4 · Configuración, barberos y Google Calendar
**Qué se hace:** asistente de primera ejecución con datos del negocio, servicios,
horarios y zona horaria; gestión para agregar, consultar, actualizar, desactivar
y reactivar barberos, incluyendo servicios permitidos, horarios y calendario
asociado. Un único Gmail del negocio autoriza y administra un calendario por
barbero. La UI permite seleccionar/asociar los calendarios y, según los permisos
OAuth aprobados, crearlos, renombrarlos y eliminarlos de forma segura. La
configuración se valida con `src/config/`.

La autorización OAuth se inicia desde la app (navegador del sistema +
redirección local, PKCE y `state`); los tokens se guardan en `userData`
protegidos con `safeStorage`. Incluir manejo de `invalid_grant` y botón
«Desconectar» que revoca el token (secciones 5 y 6). No incrustar secretos sin
decisión del usuario.

**Restricciones:**
- Reutilizar `src/connectors/google-calendar/`, sin duplicar OAuth ni cliente.
  La autorización de una cuenta no implica que esta tenga acceso a calendarios
  que pertenecen a otras cuentas: validar permisos en cada `calendarId`.
- El scope actual `calendar.events` cubre lectura/escritura de eventos, pero no
  basta por sí solo para descubrir ni administrar calendarios. Antes de cambiar
  scopes, mapear cada operación requerida a los scopes oficiales más estrechos
  (listar/seleccionar, crear/actualizar y borrar calendarios), explicar el
  consentimiento en la UI y documentar el impacto de verificación OAuth.
- Desactivar un barbero lo excluye de nuevas reservas, preservando citas,
  historial y calendario. Antes de una eliminación permanente, exigir resolver
  las citas futuras, comprobar que no queden reservas referenciadas y verificar
  qué ocurrirá con el calendario remoto. Si conserva historial, archivar en vez
  de borrar físicamente. No borrar eventos externos mediante una cascada de
  SQLite.
- La reserva debe identificar el barbero y el calendario usado. La selección
  obligatoria del barbero en el diálogo de reserva requiere coordinarse con el
  agente responsable del núcleo conversacional; no modificar NLP/conversación
  dentro de esta fase sin autorización del plan correspondiente.

**Aceptación:** configuración inválida da errores por campo; CRUD y
activar/desactivar barberos probado; cada barbero conserva su propio catálogo
permitido, horario y calendario; el asistente puede gestionar los calendarios
autorizados con los scopes aprobados; reautorización posible. Probar con dobles
la selección y validación de varios calendarios; prueba manual únicamente con
autorización explícita y calendarios de prueba.

### Fase 5 · Migración de datos y copias de seguridad
**Qué se hace:** detectar instalación previa (`negocio.json`, `data/`, `.wwebjs_auth`,
`.google_auth`) y ofrecer migración copiando (nunca moviendo) a `userData`;
migraciones de esquema SQLite versionadas para barberos, horarios, servicios
permitidos, calendario asociado y referencia de barbero/calendario en reservas;
backup automático antes de actualizar y exportación/restauración manual.
**Restricciones:** activar `PRAGMA foreign_keys=ON` en cada conexión. Usar
cascada solo para datos dependientes de configuración del barbero (por ejemplo,
sus horarios o asignaciones de servicios); la relación de reservas debe impedir
el borrado del barbero mientras existan referencias (`RESTRICT`) o conservar un
registro archivado estable. No borrar reservas confirmadas/canceladas ni
suponer que una cascada SQLite elimina eventos de Google. Una baja debe detener
nuevas reservas y requerir cancelar o reasignar las futuras antes de borrar el
calendario remoto. Las migraciones deben conservar reservas existentes sin
asignarles un barbero por suposición.
**Aceptación:** fixtures de instalaciones anteriores, integridad de claves
foráneas verificada (`foreign_key_check`), altas/ediciones/bajas con cascadas
solo en datos dependientes, baja bloqueada o archivada si hay reservas
referenciadas, migración repetida sin duplicar, restauración correcta y
disponibilidad simultánea entre barberos sin solapamientos del mismo barbero.

### Fase 6 · Instalador, actualizaciones y firma
**Qué se hace:** configurar empaquetado (NSIS por usuario, sin firma por ahora
pero con firma opcional por configuración; guía de instalación con el aviso de
SmartScreen), módulos nativos desempaquetados,
Chromium según decisión, inicio con Windows opcional, desinstalador que
conserva o elimina datos a elección, auto-actualización con rollback.
**Restricciones:** el instalador no incluye `negocio.json`, secretos, sesiones ni
datos; build reproducible y documentado; versionado semántico y notas de versión.
**Aceptación:** instalación limpia en una máquina/VM sin Node; actualización de
versión N a N+1 conservando datos; desinstalación verificada.
**Documentación:** guía de empaquetado, firma y publicación.

### Fase 7 · Endurecimiento y piloto
**Qué se hace:** reconexión de WhatsApp acotada con backoff, recuperación tras
suspensión/apagado del equipo, rendimiento y consumo, revisión de seguridad
(dependencias, CSP, IPC), manual de usuario y de soporte.
**Aceptación:** checklist de piloto con un negocio real aprobado por el usuario,
sin pérdida de mensajes pendientes (bandeja SQLite) ni citas duplicadas.

## 5. Decisiones tomadas (10/nov/2026)

Prioridades: ahorrar recursos y ofrecer un flujo simple e intuitivo. El cliente
no debe ver terminal, JSON ni rutas; asistente corto con valores por defecto;
un solo proceso de Chromium, sin sondeos ni dependencias innecesarias. Registrar
cada decisión en un ADR corto en `docs/local-desktop/`.

1. **Stack:** electron-builder; `tsc` + carga de `dist` sin bundler al inicio (UI
   HTML/TS plano). Introducir esbuild solo si se mide un problema real de
   arranque o tamaño (ADR).
2. **Instalador:** solo NSIS (.exe), instalación **por usuario** (sin UAC). Sin MSI
   ni portable. Datos siempre en `userData`, sin selector de carpeta; solo
   «exportar copia de seguridad». **Solo Windows**; macOS/Linux fuera de alcance.
3. **Actualizaciones:** automáticas en segundo plano con electron-updater desde
   **GitHub Releases**, solo canal estable. Descarga en segundo plano e instala al
   cerrar la app o con confirmación del usuario; nunca reiniciar con el runtime
   activo. Backup antes de aplicar.
4. **Firma de código:** **sin firmar** en las primeras versiones (no hay recursos).
   - Windows mostrará SmartScreen; documentar «Más información → Ejecutar de todas
     formas» con capturas en la guía de instalación.
   - electron-updater funciona sin firma en Windows y verifica el hash contra
     `latest.yml` del mismo release. Es menos robusto; aceptable para el piloto.
   - Dejar la firma como **opción de configuración** del build para activarla
     cuando haya certificado.
5. **OAuth de Google:** el proyecto OAuth del producto **ya está en producción**
   (el límite de 7 días del modo Pruebas no aplica). Límite actual: 100 usuarios
   autorizados, lo que indica que la app aún no está verificada; los clientes
   verán «Google no ha verificado esta app» y deberán pulsar «Avanzado →
   Continuar». La verificación y la consola de Google las gestiona el dueño del
   producto, no el agente.
   - Cliente de tipo «aplicación de escritorio», flujo **loopback + PKCE** y
     parámetro `state` validado. Cada negocio autoriza una cuenta; el asistente
     elige o crea un calendario por barbero. Verificar los scopes exactos para
     listar, crear, renombrar y eliminar calendarios, además de gestionar sus
     eventos; validar el acceso a cada calendario al finalizar el asistente.
   - «Importar credenciales» (`client_secret.json`) queda solo para desarrollo.
   - No incrustar `client_secret` sin decisión explícita del dueño.
   - Ver buenas prácticas de Google en la sección 6.
6. **WhatsApp/Chromium (Opción A aprobada):** ejecutar `whatsapp-web.js`/Puppeteer
   en **segundo plano (`headless: true`)** por defecto en la app de escritorio
   (ventana visible solo en modo diagnóstico), manteniendo su perfil `LocalAuth`
   aislado y el QR generado en el proceso principal como data URL PNG (`qrcode`)
   mostrado en la UI de Seresta (no se guarda en disco ni en logs). Detectar
   automáticamente **Microsoft Edge o Google Chrome instalado en el equipo**
   (`executablePath`) para no abrir ni mostrar «Chromium for Testing» y
   evaluar reducir el peso del instalador, con fallback al Chromium de Puppeteer
   empaquetado si no se encuentra ninguno. Mantener la apertura de **Google
   Calendar en el navegador predeterminado del sistema** (`shell.openExternal`);
   no compartir el perfil personal del usuario con Puppeteer.
7. **Asistente y migración:** crea `negocio.json` desde cero o importa uno
   existente. Campos mínimos: nombre del negocio, servicios (nombre y duración),
   barberos con servicios permitidos, horarios y calendario individual, zona
   horaria (detectada del sistema, editable) y una cuenta de Google autorizada;
   el resto con los valores por defecto de `src/config/`. Detectar instalaciones
   previas y **copiar** (nunca mover) a `userData`. Backups: automático antes de
   actualizar más exportación manual, en `userData/backups`, conservando los 5
   últimos.
8. **Control del runtime:** el bot arranca automáticamente al abrir la app;
   «Iniciar con Windows» opcional (desactivado por defecto). Cerrar la ventana
   la envía a la bandeja y el bot sigue activo; solo «Salir» desde la bandeja
   detiene todo con apagado limpio. Aviso la primera vez.

Pendiente: proceso hijo frente a proceso principal para el runtime (decidir en
la Fase 2 con ADR).

## 6. Buenas prácticas de OAuth de Google a aplicar

Fuente: <https://developers.google.com/identity/protocols/oauth2/resources/best-practices>
(es la advertencia que muestra la consola del proyecto).

- **Credenciales de cliente:** no codificarlas, no confirmarlas en el repositorio
  ni publicarlas; usar almacenamiento seguro.
- **Tokens de usuario:** guardarlos cifrados en reposo (en Windows,
  `safeStorage` de Electron/DPAPI) y nunca transmitirlos en texto plano.
  Revocarlos y borrarlos cuando ya no se necesiten (p. ej. al desconectar
  Google desde la app).
- **PKCE** obligatorio en apps de escritorio. Usar el parámetro `state` único y
  no adivinable, y comprobarlo antes de procesar la respuesta (anti-CSRF).
- **DPoP** (tokens de actualización vinculados a una clave del cliente) es
  recomendable para apps instaladas; evaluarlo como mejora posterior y
  registrar la decisión en un ADR.
- **Revocación/vencimiento del refresh token:** detectar `invalid_grant`, avisar
  en la UI («Reconecta tu Google Calendar») y limpiar los tokens inválidos, sin
  caer en fallos silenciosos.
- **Permisos mínimos e incrementales:** pedir solo lo necesario y mapear cada
  operación de Google Calendar a su scope; `calendar.events` permite trabajar
  con eventos, no administrar el inventario de calendarios. Explicar el permiso
  requerido para listar/crear/renombrar/eliminar calendarios y para gestionar
  sus eventos. Evitar `calendar` si scopes más limitados cubren el flujo. Si el
  usuario rechaza un permiso, deshabilitar la función correspondiente con un
  mensaje claro.
- **Navegador seguro:** abrir la autorización en el navegador del sistema; nunca
  en un WebView/BrowserWindow embebido.
- **Clientes OAuth:** se crean y configuran solo desde la consola de Google Cloud;
  auditar y borrar los que no se usen (se eliminan tras seis meses de
  inactividad).

## 7. Registro de decisiones abiertas

- Proceso hijo frente a proceso principal (Fase 2).
- Adopción de DPoP y scopes exactos de Calendar para gestionar varios
  calendarios por barbero (Fase 4).
- Política de eliminación permanente de barberos/calendarios y retención de
  reservas: el comportamiento por defecto es archivar, preservar el historial
  y no borrar citas/eventos mediante cascada automática.
- Certificado de firma y verificación de la app en Google (dueño del producto,
  antes de superar los 100 usuarios o de distribuir comercialmente).

## 8. Registro de avance

_(el agente añade aquí una entrada por fase cerrada: fecha, qué se hizo,
validaciones ejecutadas, pendientes)_

- **2026-11-10 · Fase 1 (rutas y runtime desacoplados, sin Electron)**
  - **Qué se hizo:** `AppPaths`/`resolveAppPaths` con defaults CLI (`src/runtime/app-paths.ts`); `createLocalRuntime` extraído con `start/stop`, eventos (`config-ok`, `calendar-ok`, `qr`, `ready`, `disconnected`, `error`, `started`, `stopping`, `stopped`) e inyección de dependencias para dobles (`src/runtime/local-runtime.ts`). `src/index.ts` delega en el runtime conservando env vars, mensajes y manejo de señales/fallo fatal. Rutas inyectables en WhatsApp (`LocalAuth` `dataPath`/`clientId`, `onQr`/`onDisconnected`) y Google Calendar auth/conector (`authDir`), manteniendo defaults `cwd`. Docs: `docs/local-desktop/{00-hallazgos-y-decisiones,arquitectura,rutas-de-datos}.md`.
  - **Validaciones ejecutadas:** `npx vitest run tests/runtime` (2 archivos, 3 pruebas) ✅; `npm test` (50 archivos, 873 pruebas) ✅; `npm run build` ✅; `git diff --check` ✅ (salida 0; advertencias LF/CRLF conocidas en archivos tocados/nuevos).
  - **Pruebas manuales para el usuario (no ejecutadas aquí):** (1) `npm start` / `npm run dev` con defaults actuales y `negocio.json` válido: comprobar mensajes "Configuración del negocio validada...", "Google Calendar conectado..." y "Sistema iniciado. Esperando mensajes de WhatsApp." y operación normal (requiere autorización explícita; no aisla WhatsApp/Calendar). (2) Con `BUSINESS_CONFIG_PATH` y `SQLITE_DATABASE_PATH` apuntando a rutas externas: verificar que usa/crea la BD y lee la config indicadas. (3) `npm run intent:console` y `npm run coordinator:console` con `BUSINESS_CONFIG_PATH` funcionan como antes. (4) `Ctrl+C` produce cierre limpio. No ejecutar junto a `tests/whatsapp-web/message-test.ts`.
  - **Pendientes:** Fase 2 (shell Electron, ADR proceso hijo vs principal, seguridad IPC, rebuild nativo `better-sqlite3` para Electron); `logsDir` reservado sin uso aún; QR se sigue imprimiendo en terminal cuando no hay manejador (CLI conserva comportamiento).

- **2026-11-10 · Fase 2 (shell Electron mínimo)**
  - **Qué se hizo:** estructura `src/desktop/{main,preload,renderer,shared}` con ventana segura (`contextIsolation`, `nodeIntegration:false`, `sandbox`, CSP, sin `remote`, navegación/ventanas externas controladas), preload CJS con API mínima (`window.seresta`: start/stop/getStatus, suscripción a estado/eventos) e IPC por lista blanca. Proceso principal con instancia única, control del runtime y modo simulado (`SERESTA_DESKTOP_SIMULATE=1`) para dev/smoke sin servicios reales; UI HTML/TS/CSS con paleta (Índigo #4F46E5, Índigo profundo #1E1B4B, Lavanda #F5F3FF, Acento #FFC83D, Confirmación #2BB673), estado y botones iniciar/detener. Scripts: `build:desktop`, `desktop:dev` (simulado), `desktop:dev:real`, `scripts/copy-desktop-assets.mjs`, `scripts/desktop-dev.mjs`. Docs: `adr-001-runtime-en-proceso-principal.md`, `seguridad-ipc.md`; README actualizado.
  - **Validaciones ejecutadas:** `npm run build:desktop` ✅; `npm test` (50 archivos, 873 pruebas) ✅; `npm run build` ✅; `git diff --check` ✅ (salida 0; advertencias LF/CRLF conocidas). No se ejecutó `desktop:dev:real` ni integraciones WhatsApp/Calendar reales.
  - **Pruebas manuales para el usuario (no ejecutadas aquí):** (1) `npm run desktop:dev`: abre la app, muestra estado, arranque simulado automático y botones iniciar/detener funcionales; cerrar app termina proceso Electron. (2) Intentar abrir segunda instancia: debe enfocar la existente. (3) `npm run desktop:dev:real` **solo con autorización explícita** y entorno configurado: verifica arranque/parada del runtime real y ausencia de procesos huérfanos/Chromium tras detener/cerrar. (4) `npm start`/`npm run dev` siguen funcionando como antes.
  - **Pendientes:** Playwright smoke automatizado con runtime simulado (plan lo menciona; no añadido en esta entrega), bandeja del sistema/cierre a bandeja e inicio con Windows (decisiones tomadas, fases posteriores), rebuild de `better-sqlite3` para ABI de Electron al usar runtime real empaquetado, QR/estado detallado/diagnósticos (Fase 3).


- **2026-11-12 · Fase 3 (QR, estado y diagnósticos)**
  - **Qué se hizo:** QR de vinculación generado en main como data URL en memoria (`src/desktop/main/qr.ts`, `qrcode`) a partir del evento del runtime, sin persistir ni registrar; mostrado/ocultado en UI. Servicio de estado de escritorio (`src/desktop/main/desktop-runtime-service.ts`) con estados por componente (WhatsApp/Calendar/Bandeja), acciones «Reintentar» y «Reautorizar» (Calendar: guía segura; OAuth in-app queda para Fase 4), y modo simulado con QR de prueba. Diagnóstico sanitizado y acotado (`src/desktop/main/diagnostics.ts`) con visor y exportación JSON vía diálogo en main (`diagnostics:get/export`, sin acceso directo a FS desde renderer). IPC/preload/renderer/estilos actualizados; `main.ts` reducido a bootstrap seguro. Se mantiene whatsapp-web.js como adaptador aislado en `src/connectors/whatsapp/*`.
  - **Archivos (documentados):** creados `src/desktop/main/{qr.ts,diagnostics.ts,desktop-runtime-service.ts}`; modificados `src/desktop/main/main.ts`, `src/desktop/shared/ipc.ts`, `src/desktop/preload/preload.cjs`, `src/desktop/renderer/{index.html,styles.css,renderer.ts}`, `package.json`, `package-lock.json`; docs `docs/local-desktop/{fase-3-archivos-y-modulos.md,arquitectura.md,seguridad-ipc.md}`.
  - **Validaciones ejecutadas:** `npm run build:desktop` ✅; `npm test` (54 archivos, 885 pruebas) ✅; `npm run build` ✅; `git diff --check` ✅ (salida 0; advertencias LF/CRLF conocidas). No se ejecutaron integraciones reales WhatsApp/Calendar ni `desktop:dev:real`.
  - **Pruebas manuales para el usuario (no ejecutadas aquí):** (1) `npm run desktop:dev` (simulado): verificar aparición/desaparición de QR, estados por componente, «Reintentar», panel/exportación de diagnóstico y que el exportado no contiene mensajes/tokens/teléfonos. (2) Con autorización explícita y entorno listo, `desktop:dev:real` o flujo CLI: vinculación real por QR y estados de Calendar/bandeja. No mezclar con `tests/whatsapp-web/message-test.ts`.
  - **Pendientes:** smoke Playwright simulado (Fase 2), bandeja/cierre a bandeja e «Iniciar con Windows», rebuild `better-sqlite3` para ABI de Electron y estrategia de Chromium para real/empaquetado, autorización OAuth completa en UI (Fase 4), asistente/migración/backups (Fases 4-5), instalador/actualizaciones/firma (Fase 6).

- **2026-11-13 · Fase 4 (avance: configuración básica en UI) + ajuste Chromium/pestañas**
  - **Qué se hizo:** avance inicial de configuración en escritorio (sobre esquema actual de un solo negocio/calendario, pendiente de alinear con el nuevo alcance multi-barbero cuando se defina): `src/desktop/main/config-service.ts` para estado/carga/validación/guardado de `negocio.json` reutilizando `parseBusinessConfig` de `src/config/`; IPC/preload (`config:get-status/load/validate/save`); sección/panel en UI para ver estado y editar/validar/guardar datos básicos, servicios y horarios (un intervalo por día), sin exponer JSON/rutas. Mejora de cierre de Chromium/Puppeteer: args seguros en `whatsapp-web-connector.ts` y limpieza de mejor esfuerzo de navegador/páginas, y `before-quit` en `main.ts` espera `service.stop()` (preservando persistencia `LocalAuth`). Entorno verificado con apoyo del usuario: Electron 45.3.2 + better-sqlite3 13.1.1 (Node 24.22.2) resolvió crash nativo de SQLite; flujo real validado manualmente desde la UI.
  - **Archivos (documentados):** creados `src/desktop/main/config-service.ts`, `docs/local-desktop/fase-4-avance-archivos.md`; modificados `src/desktop/{main/main.ts,shared/ipc.ts,preload/preload.cjs,renderer/index.html,renderer/styles.css,renderer.ts}`, `src/connectors/whatsapp/whatsapp-web-connector.ts`, `docs/local-desktop/solucion-problemas-desktop.md`.
  - **Validaciones ejecutadas:** `npm run build:desktop` ✅; `npm run build` ✅; `git diff --check` ✅ (salida 0; advertencias LF/CRLF conocidas). `npm test`: 889 pruebas en general, con 1 timeout intermitente en `tests/core/conversation/coordinator.test.ts` en suite completa (archivo pasó aislado; no atribuible a cambios de escritorio/config/conector).
  - **Pruebas manuales para el usuario:** confirmar que «Detener»/cerrar app no deja Chrome/Puppeteer huérfano (cerrar una vez huérfanos previos); probar cargar/validar/guardar configuración desde la UI y reiniciar runtime con ella. No ejecutar integraciones reales sin autorización ni mezclar con `tests/whatsapp-web/message-test.ts`.


- **2026-11-13 (cont.) · Fase 4 (UI/UX, acciones rápidas y base multi-barbero en configuración)**
  - **Qué se hizo (con validación visual/manual del usuario):**
    - **UI de Seresta:** imágenes corregidas (solo assets existentes `saludando/trabajando/pensando`), copiadas a `dist` (`scripts/copy-desktop-assets.mjs` ahora incluye `src/desktop/renderer/assets/`), y Seresta participa con mensajes contextuales según estado (iniciar, preparando, vincular QR, listo, desconectado/error, reautorización de Calendar). Botones **Iniciar/Reintentar/Detener** más prominentes con jerarquía/colores de paleta.
    - **Feedback y estabilidad visual:** estados `:active`/`:focus-visible`/disabled más claros, alturas mínimas para reducir “jitter”, y estado de carga en acciones async (deshabilita y muestra “Iniciando…/Guardando…/Validando…/Deteniendo…/Cerrando…” etc.) para evitar doble clic y dejar claro que el botón respondió.
    - **Acciones rápidas y configuración:** la sección pasó a **Acciones rápidas**; el editor se abre en **ventana independiente** (overlay/modal). Acciones: “Hoy no hay servicio” (cerrar/reabrir hoy) guarda `cierres` usando la `zonaHoraria`; “Abrir calendario” abre el calendario configurado. Al guardar desde el editor se **preservan campos existentes** no expuestos (`cierres`, `metodosPago`, `politicaReservas`/intervalo, etc.). Listado de barberos con enlace de calendario en Acciones rápidas.
    - **Base multi-barbero (compatibilidad):** `src/core/types.ts` añade `BarberConfig` opcional y `ConfiguracionNegocio.barbers`; `src/config/load-config.ts` acepta/valida/normaliza `barberos` (id, nombre, activo, `calendarId`, email) manteniendo `calendarId` principal para el runtime actual. Editor permite agregar/editar/quitar barberos y su calendario/enlace (avance de Fase 4, sin cambiar runtime/núcleo conversacional).
    - **Chromium/WhatsApp (sin tocar persistencia `LocalAuth`):** `close()` intenta siempre cerrar páginas/navegador (mejor esfuerzo) y se añadieron flags para reducir restauración; al detener se muestra/registrar aviso si queda ventana abierta. **Pendiente observado:** aún pueden quedar/reaparecer pestañas/sesiones de WhatsApp del perfil y, al reabrir, elegir la sesión anterior puede detener el sistema; requiere mitigación operativa y afinado adicional seguro.
  - **Archivos principales:** `src/connectors/whatsapp/whatsapp-web-connector.ts`, `src/desktop/main/desktop-runtime-service.ts`, `src/desktop/renderer/{index.html,styles.css,renderer.ts}`, `scripts/copy-desktop-assets.mjs`, `src/core/types.ts`, `src/config/load-config.ts`.
  - **Validaciones ejecutadas:** `npm run build:desktop` ✅. No se ejecutaron integraciones reales WhatsApp/Calendar por el agente; validación visual/flujo UI realizada por el usuario.
  - **Aclaraciones acordadas (para implementar):** calendarios compartibles con cuentas de barberos (permisos ver/editar según se comparta); el runtime hoy usa un solo `calendarId` y no crea/recupera calendarios ni comparte automáticamente — debe poder detectar calendario faltante/eliminado, crear/vincular calendarios por barbero en la misma cuenta autorizada y compartir el de cada barbero (sujeto a scopes/permisos y OAuth in-app). “Hoy no trabaja (barbero X)” y acciones por barbero dependen del modelo/runtime multi-barbero.

- **2026-11-14 · Fase 4 (pulido UI dashboard: desbordes, enlaces de calendario y feedback de clic)**
  - **Qué se hizo:** corrección de desbordes por IDs largos de calendario (grid/inputs con `min-width: 0`, `minmax`, `text-overflow`, ajuste en resumen de barberos). “Abrir calendario” evita abrir múltiples pestañas (guarda temporal + deshabilitación breve) y muestra aviso de que el navegador puede no pasar al frente (apertura externa depende del SO/navegador). Feedback de interacción más claro: estados `:active`/`.is-pressed`, `:focus-visible`, y estados de carga/deshabilitación en acciones (config, diagnósticos, acciones rápidas, tarjetas de componentes, inicio/reintento/detener) para indicar que el clic se registró y reducir doble clic/jitter.
  - **Archivos:** `src/desktop/renderer/{styles.css,renderer.ts}`.
  - **Validaciones ejecutadas:** `npm run build:desktop` ✅. Sin integraciones reales WhatsApp/Calendar.

- **2026-11-17 - Fase 4 (multi-barbero: calendario, runtime, UI y OAuth callback; sin pruebas manuales)**
  - **Qué se hizo:**
    - **Config y provisionamiento de calendarios:** `negocio.json` preparado para creación automática (barberos sin `calendarId`, `calendarId` raíz vacío). `src/config/load-config.ts` acepta `calendarId` pendiente cuando hay barberos y lo normaliza a estado pendiente compatible; valida/normaliza campos por barbero (`serviceIds`, `horariosAtencion`/`businessHours`, `calendarUrl`, `email`, `cierres`). `ensureBarberCalendarsInConfig`/conector crean calendarios secundarios, asignan `calendarId`/`calendarUrl` y comparten por ACL como mejor esfuerzo; acción IPC/UI "Crear calendarios faltantes".
    - **Runtime y calendario:** `src/runtime/local-runtime.ts` omite verificación de Calendar único en estado pendiente, verifica calendarios de barberos activos al iniciar y envuelve operaciones con recuperación ante `CalendarAccessError` 404 de barbero (intenta recrear calendario, actualiza en memoria y persiste config, reintenta). `src/connectors/google-calendar/google-calendar-connector.ts` añade `CalendarAccessError` y manejo/errores accionables para 401/403/404 en operaciones de disponibilidad/eventos (scope ampliado a `https://www.googleapis.com/auth/calendar`; requiere reautorizar con `npm run calendar:auth`). `src/core/conversation/cancellation-flow.ts` elimina eventos usando el calendario del barbero cuando aplica, con compatibilidad legada.
    - **Modelo por barbero (núcleo/config):** `src/core/types.ts`/`BarberConfig` incluye cierres por barbero (`closures`); `src/core/booking/barber-policy.ts` (`getBusinessForBarber`) combina horario/cierres del barbero con los generales. Persistencia externa del runtime conserva cierres/horarios/servicios por barbero.
    - **UI escritorio:** editor de barbero con email, servicios permitidos (`serviceIds`) y horario personalizado por barbero; acciones rápidas por barbero en resumen (abrir calendario, "Hoy no trabaja"/disponible hoy con cierre por barbero y zona horaria, activar/desactivar para nuevas reservas con baja segura conservando historial) y provisión de calendarios faltantes. `src/connectors/google-calendar/auth-cli.ts` muestra página HTML amigable (UTF-8, estilo Seresta) en éxito/cancelación/error del callback OAuth, con indicación de volver a Seresta e intento de cierre automático.
  - **Validaciones ejecutadas:** `npm run build` OK; `npm run build:desktop` OK. `npm test`: 59 archivos, 920 pruebas OK (suite completa). No se ejecutaron integraciones reales de WhatsApp/Google Calendar ni pruebas manuales de entorno autorizado (no permitidas en sesión).
  - **Pruebas manuales pendientes (cuando haya autorización):** reautorizar (`npm run calendar:auth`, scope `calendar`), "Crear calendarios faltantes", flujo completo de reserva/cancelación, crear cita con un barbero y otra con distinto barbero a la misma fecha/hora (debe permitirse) y misma fecha/hora con el mismo barbero (debe rechazarse), verificar evento en calendario correcto y `barberId` en reserva/cancelación, simular calendario de barbero eliminado/inaccesible para validar recreación/errores accionables. No mezclar con `tests/whatsapp-web/message-test.ts`.

- **2026-12-06 - Prueba manual Electron + ajuste de mensaje de horario (conversación)**
  - **Qué se hizo:** prueba manual de la app Electron (creación de calendario funciona; configuración de horarios limitada a un intervalo por día; UI cargada/poco legible, pendiente de pulido en Fase 4). Se analizó una conversación real de reserva: el flujo/NLP funcionó (captura de servicio+fecha+hora en un mensaje, ambigüedad de "9:00" y aclaración "Tarde" -> 21:00 resuelta correctamente), pero el mensaje para hora fuera de horario era confuso ("no cabe en el horario..."). Se corrigió en `src/core/conversation/booking-replies.ts` para indicar claramente "fuera del horario de atención para un servicio de X minutos" manteniendo la pista del horario del negocio.
  - **Validaciones ejecutadas:** reproducción local con stores en memoria (sin integraciones reales). `npx vitest run tests/core/conversation/coordinator.test.ts tests/core/booking` (10 archivos, 178 pruebas) OK. `npm run build` OK. No se ejecutó suite completa ni WhatsApp/Calendar reales.
  - **Notas:** "Tarde" tras ambigüedad sí recibió respuesta en reproducción (el log del usuario parecía incompleto). El problema era de wording en núcleo conversación/reservas, no de NLP.

- **2026-12-07 - Fase 4 (reestructuración modular y rediseño de UI Electron con menú lateral y avisos emergentes)**
  - **Qué se hizo:** reemplazo del monolito `src/desktop/renderer/renderer.ts` (1,068 líneas) por arquitectura modular en `src/desktop/renderer/` con Preact + TypeScript estricto (`tsconfig.json` propio, cero `any`, cero `innerHTML` con datos de usuario, cero estilos inline), `@tabler/icons-preact`, avisos emergentes inmediatos (`notyf`) y diálogos de confirmación claros (`sweetalert2` variante ESM sin `<style>` dinámico para cumplir CSP `style-src 'self'`), empaquetados localmente con `esbuild` (`scripts/build-desktop-renderer.mjs`, documentado en `docs/local-desktop/adr-002-ui-preact-esbuild.md`).
  - **Diseño y UX:** menú lateral colapsable de 5 secciones (`Inicio`, `Barberos`, `Conexiones`, `Configuración`, `Ayuda`) con indicadores de atención; Dashboard (`DashboardView.tsx`) con banner semántico afirmativo/negativo + mascota Seresta, tarjetas por componente, 4 accesos rápidos, panel «Barberos de hoy» y consola técnica desplegable; selector visual de servicios por barbero (chips), editor único reutilizable de horarios multi-tramo (`HoursEditor.tsx` con descansos) y preservación de metadatos por `originalId` en vez de índice `[index]` (`config-model.ts`).
  - **Validaciones ejecutadas:** `npm run build:desktop` ✅; `npm run build` ✅; pruebas unitarias nuevas en `tests/desktop/renderer-model.test.ts` (6/6 pruebas) ✅; suite completa `npx vitest run --maxWorkers=4` (60/61 archivos, 937/938 pruebas OK; único fallo preexistente en `tests/core/conversation/coordinator-entry-experience.test.ts` por el cambio de wording del 06/12 en `booking-replies.ts`, fuera del alcance de escritorio); `git diff --check` ✅. Sin ejecutar WhatsApp/Calendar reales.

- **2026-12-08 - OAuth in-app (backend), safeStorage transición y soporte multi-intervalos**
  - **Qué se hizo:** (1) OAuth Google Calendar in-app en backend: `oauth-loopback.ts` con navegador del sistema + loopback, PKCE S256 + `state`; `DesktopRuntimeService` con `connectGoogleCalendar`/`disconnectGoogleCalendar`/`getCalendarAuthStatus`, reautorización real desde app, revocación de token y limpieza local en desconexión, detección de `invalid_grant` con limpieza de tokens y estado accionable. IPC/preload/main expuestos (front ya tiene API tipada). (2) Tokens con `safeStorage` en desktop (`tokens.enc`) con migración desde `tokens.json`; en transición se mantiene `tokens.json` para compatibilidad CLI (pruebas por consola/Electron). Borrado estricto del plano diferido a publicación con `SERESTA_DELETE_PLAIN_TOKENS=1` (documentado). (3) Soporte de horarios con múltiples intervalos por día en editor (negocio/barbero): render/alta/quitar y recolección de intervalos; CSS mínimo sin rediseño (frontend luego ajustó estructura). (4) Deuda config: `parseClosures` parametrizado para cierres de barbero, sin `any`, validando fecha real.
  - **Validaciones ejecutadas:** `npm run build` OK. `npm run build:desktop` OK (front listo). `tests/core/config/load-config.test.ts` 26/26 OK. Sin pruebas OAuth/WhatsApp/Calendar reales.
  - **Estado Fase 4 (pendientes):** 1) falta UI/cableado fino de conectar-reconectar-desconectar Google + prueba manual; 2) falta gestión completa de calendarios (listar/seleccionar/vincular/renombrar/eliminar seguro) código; 3) falta asistente de primera ejecución código; 4) pulido UI aceptable para v1; 5) falta prueba E2E manual; 6) coordinación compartida: Núcleo Conversacional (selección/flujo `barberId`) + Local (runtime/conectores/storage/UI) + zona compartida (`types/config/contratos`).

- **2026-12-08 (cont.) - Punto 2 calendarios, punto 3 arranque inicial y nota comercial**
  - **Qué se hizo:** Punto 1 validado manualmente (conectar/reconectar/desconectar Google OK; `invalid_grant` no probado). Punto 2: backend para listar/vincular/renombrar/eliminar calendarios y vincular calendario existente a barbero (IPC/preload/API). UI en Barberos: vincular existente + desvincular; renombrar/eliminar en Google retirados de UI por fiabilidad/seguridad (se recomienda gestionar desde Google Calendar; handlers backend se conservan). Punto 3 (base): backup automático de config antes de guardar (últimos 5 en `backups/`) y overlay de primera ejecución con botón “Configuración inicial” que lleva a Configuración.
  - **Validaciones:** `npm run build` OK, `npm run build:desktop` OK. Pruebas manuales punto 1 OK (excepto `invalid_grant`).

- **2026-12-09 - Fase 4 (flujo guiado: calendario eliminado o sin acceso)**
  - **Qué se hizo:** (1) **Runtime:** nuevo evento `calendar-missing` (calendario, barbero, estado HTTP). La comprobación de inicio revisa cada calendario de barbero; si uno no existe o perdió acceso, emite el aviso y falla con mensaje accionable. Se retiró la recreación automática silenciosa: crear o vincular vuelve a ser decisión explícita del dueño. (2) **Conector:** `checkBarberCalendars` (estados `ok/missing/forbidden/error`, sin modificar configuración) y `createBarberCalendarInConfig` (crea calendario secundario para un barbero y lo comparte por ACL si tiene correo). (3) **IPC/preload/API:** `calendar:verify` y `calendar:create-for-barber`. (4) **UI:** «Barberos» verifica al abrirse (solo con Google conectado) y muestra por barbero una insignia y un aviso con «Crear uno nuevo» y «Vincular existente»; Inicio y el banner distinguen calendario faltante de una reautorización OAuth y ofrecen «Revisar calendarios».
  - **Archivos:** `src/runtime/local-runtime.ts`, `src/connectors/google-calendar/google-calendar-connector.ts`, `src/desktop/{shared/ipc.ts,main/main.ts,main/desktop-runtime-service.ts,preload/preload.cjs,renderer/api.ts,renderer/status-copy.ts,renderer/styles/views.css,renderer/views/BarbersView.tsx,renderer/views/DashboardView.tsx}`, `tests/{runtime/local-runtime.test.ts,connectors/google-calendar/google-calendar-connector.test.ts,desktop/renderer-model.test.ts}`, `docs/local-desktop/arquitectura.md`, `README.md`.
  - **Validaciones ejecutadas:** `npx vitest run tests/runtime tests/connectors/google-calendar tests/desktop` ✅; suite completa `npx vitest run --maxWorkers=4` (63 archivos, 955 pruebas) ✅; `npm run build` ✅; `npm run build:desktop` ✅; `git diff --check` ✅ (solo advertencias LF/CRLF conocidas). No se ejecutaron WhatsApp/Calendar reales.
  - **Pruebas manuales pendientes (requieren autorización explícita):** (1) eliminar en Google el calendario de un barbero y abrir «Barberos»: debe marcarse «Calendario no encontrado»; (2) «Crear uno nuevo» debe crear, vincular y compartir si hay correo; (3) iniciar con un calendario faltante debe impedir el inicio y ofrecer «Revisar calendarios»; (4) comprobar que una cita confirmada sigue siendo cancelable tras vincular un calendario nuevo.

- **2026-12-09 (cont.) - Fase 4 (corrección de 3 hallazgos manuales en detección, listado y bloqueo de inicio por calendario)**
  - **Qué se hizo:** tras prueba manual del flujo guiado y recuperación de sesión interrumpida del agente de backend, se completaron y endurecieron los 3 puntos reportados: (1) **Detección real de calendarios eliminados o retirados:** `getCalendarMetadata` verifica tanto `calendars.get` como `calendarList.get` (404/410 y `deleted: true`) y soporta códigos `status`/`code` de `gaxios` v7; `BarbersView.tsx` revalida automáticamente al volver del navegador (`focus`/`visibilitychange`) y expande las tarjetas con problemas para no ocultar el aviso. (2) **Listado limpio en «Vincular existente»:** `toCalendarListItems` filtra `deleted: true` y calendarios de solo lectura (`reader`/`freeBusyReader`); `listCalendars` comprueba cada secundario candidato contra `calendars.get` para descartar entradas huérfanas durante la propagación de Google, y `BarbersView` nunca reutiliza caché previa. (3) **Bloqueo de inicio con barbero activo sin calendario:** tanto `createLocalRuntime` como `DesktopRuntimeService` (incluido `SERESTA_DESKTOP_SIMULATE=1` cuando existe `negocio.json`) bloquean el inicio si algún barbero activo carece de calendario (`unlinked` o `pending-calendar`) o si el calendario desapareció, mostrando «Revisar calendarios» en el banner principal, la tarjeta de Google Calendar y un indicador en el menú lateral. Además se limpió `withBarberCalendarUnlinked` (sincronizando el `calendarId` raíz sin `any`), se eliminaron estilos inline y se corrigió `seresta-saludo.webp` en el asistente inicial.
  - **Archivos:** `src/connectors/google-calendar/google-calendar-connector.ts`, `src/runtime/local-runtime.ts`, `src/desktop/main/{desktop-runtime-service.ts,main.ts}`, `src/desktop/renderer/{App.tsx,config-model.ts,components/Sidebar.tsx,views/BarbersView.tsx,views/DashboardView.tsx,styles/views.css}`, `tests/{connectors/google-calendar/google-calendar-connector.test.ts,runtime/local-runtime.test.ts,desktop/renderer-model.test.ts,desktop/desktop-runtime-service.test.ts}`, `docs/local-desktop/arquitectura.md`.
  - **Validaciones ejecutadas:** `npx vitest run tests/desktop tests/runtime tests/connectors tests/architecture` (7 archivos, 43 pruebas) ✅; `npm run build` ✅; `npm run build:desktop` ✅; `git diff --check` ✅.

- **2026-12-12 - Fase 4 (validación manual del flujo de calendarios + corrección de auto-despliegue de tarjeta)**
  - **Qué se hizo:** el usuario validó manualmente con Google Calendar real: Prueba 1 (detección de calendario eliminado ✅, salvo que la tarjeta no se desplegaba sola), Prueba 2 («Vincular existente» sin listar el eliminado y «Crear uno nuevo» ✅) y Prueba 3 (bloqueo de inicio con barbero sin calendario y acción «Revisar calendarios» ✅). Se corrigió el auto-despliegue en `src/desktop/renderer/views/BarbersView.tsx`: `refreshCalendarChecks` ahora usa las instancias activas (`barbersRef.current`) en lugar de regenerar `uid` nuevos con `configToFormDraft`, preserva tarjetas abiertas con alerta al recargar `config` y ubica el recuadro amarillo (`.inline-callout`) justo debajo del encabezado del barbero (visible incluso si el usuario minimiza la tarjeta). Se actualizó `README.md` con lo completado y lo pendiente.
  - **Validaciones ejecutadas:** `npm run build:desktop` ✅; `npx vitest run tests/desktop` ✅; `git diff --check` ✅.
  - **Pendiente manual inmediato:** Prueba 4 (verificar cancelación por WhatsApp de una cita confirmada tras eliminar el calendario anterior y crear/vincular uno nuevo).

- **2026-12-14 - Fase 4 (endurecimiento de detección/listado y estado visible del calendario)**
  - **Qué se hizo:** se reforzó el flujo guiado ya validado el 12/12: (1) `listCalendars` solicita también las entradas en papelera (`showDeleted: true`) y las descarta, además de probar cada calendario secundario candidato contra `calendars.get` para no ofrecer uno eliminado durante la propagación de Google; (2) el inicio del runtime usa `checkBarberCalendars` (metadatos + lista de la cuenta) además de la consulta de eventos, de modo que un calendario en papelera que aún responde por ID no se considere sano; (3) la insignia de cada barbero distingue «Calendario verificado», «Calendario no encontrado», «Sin acceso», «Revisar calendario» y «Calendario sin verificar» en lugar de mostrar «vinculado» como si estuviera sano; (4) al desvincular/eliminar un calendario se vuelve a comprobar el estado y la lista de «Vincular existente» nunca reutiliza caché previa.
  - **Archivos:** `src/connectors/google-calendar/google-calendar-connector.ts`, `src/runtime/local-runtime.ts`, `src/desktop/renderer/views/BarbersView.tsx`, `tests/connectors/google-calendar/google-calendar-connector.test.ts`, `tests/runtime/local-runtime.test.ts`.
  - **Validaciones ejecutadas:** `npx vitest run tests/runtime tests/connectors/google-calendar tests/desktop --maxWorkers=4` (5 archivos, 30 pruebas) ✅; suite completa `npx vitest run --maxWorkers=4` (65 archivos, 981 pruebas) ✅; `npm run build` ✅; `npm run build:desktop` ✅; `git diff --check` ✅ (solo advertencias LF/CRLF conocidas). No se ejecutaron WhatsApp/Calendar reales.
  - **Pendiente manual:** se mantiene la Prueba 4 (cancelar por WhatsApp una cita confirmada después de eliminar y crear/vincular un calendario nuevo).

- **2026-12-15 - Fase 4 (asistente guiado de primera ejecución)**
  - **Qué se hizo:** se reemplazó el overlay informativo de primera ejecución por un asistente guiado paso a paso. Pasos: bienvenida, negocio (nombre/WhatsApp/zona horaria), servicios (duración/precio), horarios semanales (reutiliza `HoursEditor`), equipo opcional, conexión a Google Calendar con listado/selección/creación de calendario desde la app, y resumen con «Guardar sin iniciar» o «Guardar y empezar». La validación por paso reutiliza las reglas de forma compatible con `parseBusinessConfig`/`formDraftToConfig`; al guardar con barberos intenta crear calendarios faltantes (mejor esfuerzo, sin perder la configuración guardada). Se agregó IPC/preload/main para crear calendarios secundarios (`google:create-calendar`) y se expuso `COMMON_TIMEZONES` compartido.
  - **Archivos:** `src/desktop/renderer/first-run.ts`, `src/desktop/renderer/components/FirstRunWizard.tsx`, `src/desktop/renderer/App.tsx`, `src/desktop/renderer/config-model.ts`, `src/desktop/renderer/views/ConfigView.tsx`, `src/desktop/renderer/api.ts`, `src/desktop/preload/preload.cjs`, `src/desktop/shared/ipc.ts`, `src/desktop/main/main.ts`, `src/desktop/renderer/styles/layout.css`, `tests/desktop/first-run-model.test.ts`, `tests/connectors/google-calendar/google-calendar-connector.test.ts`.
  - **Validaciones ejecutadas:** `npx vitest run tests/desktop/first-run-model.test.ts` (9 pruebas) ✅; `npx vitest run tests/desktop tests/connectors/google-calendar --maxWorkers=4` (33 pruebas) ✅; suite completa `npx vitest run --maxWorkers=4` (66 archivos, 991 pruebas) ✅; `npm run build` ✅; `npm run build:desktop` ✅; `git diff --check` ✅. No se ejecutaron WhatsApp/Calendar reales.
  - **Nota:** la importación/migración de una instalación previa a `userData` no se incluyó aquí; queda para Fase 5.

- **2026-12-18 - Fase 5 (inicio: rutas userData, migración legacy y versionado SQLite)**
  - **Qué se hizo:** (1) **Rutas de escritorio en `userData`**: nuevo `apps/local/src/desktop/main/desktop-paths.ts` resuelve rutas por defecto bajo `app.getPath('userData')` (`config/negocio.json`, `data/appointments.sqlite`, `google-auth/`, `whatsapp-auth/`, `logs/`) y respeta overrides por env (`BUSINESS_CONFIG_PATH`, `SQLITE_DATABASE_PATH`, `GOOGLE_AUTH_DIR`, `WHATSAPP_AUTH_DIR`). `main.ts` y `DesktopRuntimeService` usan esas rutas para config, runtime, Google auth y Calendar. (2) **Migración legacy segura**: al iniciar desktop, si el destino en `userData` está vacío y existe dato legacy en cwd, copia (nunca mueve, nunca sobrescribe) config/BD/sesión WhatsApp/auth Google; registra resultado en consola. (3) **SQLite versionado**: `sqlite-schema.ts` aplica migraciones por `PRAGMA user_version` (v1 base), preserva datos y falla con mensaje claro si la BD es más nueva que la app; `sqlite-storage.ts` activa `foreign_keys` por conexión y crea respaldo `.before-migration-*.bak` (incluye WAL/SHM) solo cuando una BD existente requiere migración.
  - **Archivos:** `apps/local/src/desktop/main/desktop-paths.ts`, `apps/local/src/desktop/main/main.ts`, `apps/local/src/desktop/main/desktop-runtime-service.ts`, `apps/local/src/storage/sqlite-schema.ts`, `apps/local/src/storage/sqlite-storage.ts`, `tests/local/desktop/desktop-paths.test.ts`, `docs/PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md`.
  - **Validaciones ejecutadas:** `npx vitest run tests/local/desktop/desktop-paths.test.ts` (3 pruebas) ✅; `npx vitest run tests/local --maxWorkers=4` (12 archivos, 73 pruebas) ✅; suite completa `npx vitest run --maxWorkers=4` (68 archivos, 995 pruebas) ✅; `npm run build` ✅; `npm run build:desktop` ✅. No se ejecutó Electron/WhatsApp/Calendar real.
  - **Pendiente Fase 5:** UI/flujo explícito de “ofrecer migración” con resumen visible al usuario (hoy copia automática segura cuando destino está vacío); exportación/restauración manual desde UI; backups automáticos antes de actualizar app (updater); diagnóstico/logs endurecidos; decisión de empaquetado/instalador/firma.

- **2026-12-18 - Fase 5 (multi-rubro UI, según contrato del Núcleo)**
  - **Qué se hizo:** se integró el soporte multi-rubro en la UI de escritorio sin romper `barberId` ni configs existentes: (1) `config-model` lee/guarda `tipoNegocio` y `etiquetaProfesional` (con compatibilidad `businessType/staffLabel`); (2) `FirstRunWizard` y `ConfigView` permiten elegir tipo de negocio y, para “Otro”, definir etiqueta singular/plural; el wizard precarga servicios sugeridos del perfil cuando los servicios aún son los predeterminados; (3) `Sidebar`, `DashboardView` y `BarbersView` muestran la etiqueta dinámica del equipo (`barberos/estilistas/manicuristas/profesionales`, etc.) en labels visibles; (4) se añadió `business-profile-ui.ts` en renderer (copia UI alineada con `packages/core/src/config/business-profiles.ts` porque el tsconfig del renderer no incluye core).
  - **Archivos:** `apps/local/src/desktop/renderer/business-profile-ui.ts`, `apps/local/src/desktop/renderer/config-model.ts`, `apps/local/src/desktop/renderer/components/FirstRunWizard.tsx`, `apps/local/src/desktop/renderer/views/ConfigView.tsx`, `apps/local/src/desktop/renderer/components/Sidebar.tsx`, `apps/local/src/desktop/renderer/views/DashboardView.tsx`, `apps/local/src/desktop/renderer/views/BarbersView.tsx`, `apps/local/src/desktop/renderer/App.tsx`, `docs/PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md`.
  - **Validaciones ejecutadas:** `npm run build:desktop` ✅; `npm run build` ✅; `npx vitest run tests/local/desktop/first-run-model.test.ts` (9 pruebas) ✅; suite completa `npx vitest run --maxWorkers=4` (71 archivos, 1017 pruebas) ✅. No se ejecutó Electron/WhatsApp/Calendar real.
  - **Nota:** no se renombró `barberId` ni se modificó `packages/core`; la fuente canónica de perfiles sigue siendo el núcleo.

- **2026-12-22 - Fase 5 (multi-rubro: importar catálogo canónico del Núcleo)**
  - **Qué se hizo:** con el contrato del Núcleo cerrado, `business-profile-ui.ts` dejó de duplicar el catálogo y ahora importa directamente `BUSINESS_PROFILES`, `BUSINESS_TYPES`, `getStaffLabel`, `capitalizeStaffLabel` e `isBusinessType` de `packages/core/src/config/business-profiles.ts`; se eliminaron las plantillas rápidas hardcodeadas de `first-run.ts` y se usan los servicios sugeridos del perfil. `config-model` normaliza un `tipoNegocio` desconocido a `barberia` al leer y guardar. Textos del asistente y validación de equipo pasan a lenguaje genérico (negocio/persona/equipo).
  - **Archivos:** `apps/local/src/desktop/renderer/business-profile-ui.ts`, `apps/local/src/desktop/renderer/config-model.ts`, `apps/local/src/desktop/renderer/first-run.ts`, `apps/local/src/desktop/renderer/components/FirstRunWizard.tsx`, `tests/local/desktop/first-run-model.test.ts`, `tests/local/desktop/renderer-model.test.ts`, `docs/PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md`.
  - **Validaciones ejecutadas:** `npm run build:desktop` ✅; `npm run build` ✅; pruebas dirigidas (25) ✅; suite completa `npx vitest run --maxWorkers=4` (71 archivos, 1021 pruebas) ✅. No se ejecutó Electron/WhatsApp/Calendar real.
  - **Pendiente para pulido UI (agente UI):** quedan textos visibles con «barbero/barbería» en `HelpView`, `ConnectionsView`, `SerestaCompanion`, `tour.ts`, `status-copy.ts`, `App.tsx` y avisos de `DashboardView`/`BarbersView`; usar `resolveStaffLabels`/`staffPluralLabel` donde aplique sin renombrar `barberId`.

- **2026-12-22 · Fase 5 (SQLite v2: catálogo relacional de equipo e integridad)**
  - **Qué se hizo:** `sqlite-schema.ts` sube a `SQLITE_SCHEMA_VERSION = 2` con migración versionada e idempotente: nuevas tablas `business_barbers`, `barber_schedules` y `barber_services` (claves foráneas con `ON DELETE CASCADE` solo para datos dependientes del barbero), columnas `reservations.barber_id` y `calendar_id` con backfill desde el payload histórico (sin asignar barberos por suposición), triggers que impiden borrar físicamente un barbero con reservas referenciadas y verificación final con `PRAGMA foreign_key_check`. `sqlite-storage.ts` expone `businessCatalog` y `openSqliteStorage` respeta `foreign_keys=ON` por conexión; `apps/local/src/storage/sqlite-business-catalog.ts` sincroniza barberos/horarios/servicios/calendario desde `negocio.json` (`syncFromBusinessConfig`), archiva los que desaparecen de la config, asocia calendario a reservas históricas del mismo barbero y ofrece baja segura (`deleteBarber`: archiva si hay reservas, elimina con cascada si no). El runtime sincroniza el catálogo al arrancar (`local-runtime.ts`).
  - **Archivos:** `apps/local/src/storage/sqlite-schema.ts`, `apps/local/src/storage/sqlite-storage.ts`, `apps/local/src/storage/sqlite-business-catalog.ts` (nuevo), `apps/local/src/storage/sqlite-reservation-repository.ts`, `apps/local/src/runtime/local-runtime.ts`, `tests/local/storage/sqlite-migrations-catalog.test.ts` (nuevo), `docs/PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md`.
  - **Validaciones ejecutadas:** `npx vitest run tests/local/storage/sqlite-migrations-catalog.test.ts tests/local/storage/sqlite-reservation-repository.test.ts` (16 pruebas) ✅; `npx vitest run tests/local --maxWorkers=4` (13 archivos, 84 pruebas) ✅; suite completa (ver último registro) ✅; `npm run build` ✅; `npm run build:desktop` ✅. No se ejecutó Electron/WhatsApp/Calendar real.

- **2026-12-22 · Fase 5 (backend de copias: exportar/restaurar + respaldo pre-actualización)**
  - **Qué se hizo:** nuevo `apps/local/src/desktop/main/data-backup.ts` con paquete JSON versionado (`format: seresta-local-backup`, `version: 1`) que incluye la configuración validada con `parseBusinessConfig` y un snapshot consistente de SQLite vía API `backup()` de `better-sqlite3` (base64). Ofrece `buildDataBackupBundle`, `exportDataBackup`, `createLocalBackup` (rotación por prefijo, últimos 5 por defecto), `createPreUpdateBackup` (respaldo antes de actualizar para el futuro updater), `validateBackupBundle`/`readBackupBundle` (rechaza formato/versión/fecha/schema más nuevo y BD que no pase `integrity_check`), y `restoreDataBackup` (valida todo antes de tocar datos, crea respaldo de seguridad `pre-restore` del estado actual, escribe config y BD con reemplazo atómico y limpia `-wal`/`-shm` obsoletos). No se tocaron IPC/preload todavía: el contrato de canales queda para coordinar con la UI.
  - **Archivos:** `apps/local/src/desktop/main/data-backup.ts` (nuevo), `tests/local/desktop/data-backup.test.ts` (nuevo), `docs/PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md`.
  - **Validaciones ejecutadas:** `npx vitest run tests/local/desktop/data-backup.test.ts` (5 pruebas) ✅; `npm run build` ✅; suite completa (ver último registro) ✅. No se ejecutó Electron/WhatsApp/Calendar real.

- **2026-12-22 · Fase 5 (logs rotativos endurecidos y diagnóstico sanitizado)**
  - **Qué se hizo:** nuevo `apps/local/src/desktop/main/file-logger.ts` con `RotatingFileLogger` (escritura síncrona en `userData/logs`, rotación por tamaño 1 MiB y 5 históricos por defecto, nunca lanza si falla el disco) y `redactSensitiveText` (oculta correos, teléfonos, tokens/secretos y rutas de usuario). `diagnostics.ts` usa la misma sanitización y admite un escritor de log inyectable; `desktop-runtime-service.ts` lo conecta vía opción `log`; `main.ts` reemplaza `desktop-crash.log` por el logger rotativo y registra migración/errores de proceso. La exportación de diagnóstico sigue omitiendo QR y `calendarId`.
  - **Archivos:** `apps/local/src/desktop/main/file-logger.ts` (nuevo), `apps/local/src/desktop/main/diagnostics.ts`, `apps/local/src/desktop/main/desktop-runtime-service.ts`, `apps/local/src/desktop/main/main.ts`, `tests/local/desktop/file-logger-diagnostics.test.ts` (nuevo), `docs/PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md`.
  - **Validaciones ejecutadas:** `npx vitest run tests/local/desktop/file-logger-diagnostics.test.ts tests/local/desktop/desktop-runtime-service.test.ts` (6 pruebas) ✅; suite completa `npx vitest run --maxWorkers=4` (74 archivos, 1038 pruebas) ✅; `npm run build` ✅; `npm run build:desktop` ✅; `git diff --check` ✅ (solo avisos LF→CRLF). No se ejecutó Electron/WhatsApp/Calendar real.

### Estado para retomar

- **Completado:** Fases 0-3 base; Fase 4 funcionalmente cerrada. Multi-barbero (config/modelo/UI), provisionamiento calendarios, cierres/horarios/servicios por barbero, runtime verificación por barbero (con aviso `calendar-missing` y sin recreación automática), errores Calendar accionables, flujo guiado de calendario eliminado/sin acceso, OAuth in-app backend (PKCE+state+loopback, connect/disconnect/status, invalid_grant, safeStorage transición CLI/desktop), soporte multi-intervalos, UI conexiones Google, gestión de calendarios (vincular existente/desvincular en UI; crear faltantes; backend rename/delete conservado), backup automático de config (5 últimos), asistente guiado de primera ejecución. Validación manual: Pruebas 1-3 del flujo de calendarios ✅.
- **Falta para cerrar Fase 4 (solo pendientes manuales/no bloqueantes, movidos según acuerdo):** (1) Prueba 4 manual (cancelar por WhatsApp una cita confirmada tras cambiar calendario) → pendiente para Fase 7/piloto; (2) prueba manual opcional de `invalid_grant` → pendiente no prioritario; (3) E2E manual autorizado (2 barberos misma hora / mismo barbero rechazado, reauth) → pendiente para Fase 7/piloto. La migración/importación a `userData` queda para Fase 5. Pulido UI y nota de coordinación `barberId` se dan por cerrados.
- **Fase 5 (en curso):** backend avanzado (rutas `userData` + migración legacy segura + SQLite v2 con catálogo relacional de equipo y respaldo antes de migrar + copias exportar/restaurar y pre-actualización + logs rotativos y diagnóstico sanitizado + multi-rubro en UI). Falta: exponer copias/restauración y migración asistida por IPC/UI, UI de migración con resumen/decisión explícita, conectar `createPreUpdateBackup` al updater de Fase 6, empaquetado/instalador/actualizaciones/firma. La UI debe detener el runtime antes de restaurar datos.

#### Handoff para bloque UI (Fase 5)

- **Rutas UI (renderer):** `apps/local/src/desktop/renderer/App.tsx`, `views/` (`DashboardView.tsx`, `BarbersView.tsx`, `ConfigView.tsx`, `ConnectionsView.tsx`, `HelpView.tsx`), `components/` (`FirstRunWizard.tsx`, `Sidebar.tsx`, etc.), `config-model.ts`, `first-run.ts`, `business-profile-ui.ts`, `api.ts`, `status-copy.ts`, `styles/`.
- **Rutas main/preload/IPC:** `apps/local/src/desktop/main/main.ts`, `apps/local/src/desktop/main/desktop-runtime-service.ts`, `apps/local/src/desktop/main/desktop-paths.ts`, `apps/local/src/desktop/preload/preload.cjs`, `apps/local/src/desktop/shared/ipc.ts`.
- **Backend ya listo (usar, no reimplementar):** resolución de rutas userData + migración legacy segura en `desktop-paths.ts` (`resolveDesktopAppPaths`, `migrateLegacyDesktopData`, `MigrationReport`); backups de config en `config-service.ts` (`backups/`, últimos 5); backup de BD antes de migración SQLite en `storage/sqlite-storage.ts`; catálogo SQLite de barberos/horarios/servicios/calendario en `storage/sqlite-business-catalog.ts` (`syncFromBusinessConfig`, `deleteBarber`); copias de datos (paquete JSON con config + SQLite, exportar/restaurar/rotación/pre-actualización) en `desktop/main/data-backup.ts` (`exportDataBackup`, `restoreDataBackup`, `createLocalBackup`, `createPreUpdateBackup`, `validateBackupBundle`); logs rotativos y sanitizados en `desktop/main/file-logger.ts` + `desktop/main/diagnostics.ts`; diagnóstico exportable en `diagnostics.ts`/IPC `diagnostics:export`.
- **Pendiente de contrato IPC (coordinar):** canales/preload para exportar/restaurar copias y para el flujo de migración con resumen/decisión. Restaurar requiere detener el runtime real antes de reemplazar config/BD.
- **Conocimiento previo:** la migración legacy actual es automática y segura (copia, no mueve, no sobrescribe; solo si destino vacío; rutas con env override se omiten). El plan pide además UI con resumen/decisión explícita. No tocar `packages/core` (salvo coordinación). No renombrar `barberId`. Validar con `npm run build:desktop` y pruebas `tests/local/desktop`.
- **Comercialización/licenciamiento (decisión actualizada 15/12/2026, fase futura post-MVP):** mantener el motor ejecutándose **localmente** en la v1 de Seresta Local (no migrar el motor al Worker por ahora; usar el Worker únicamente para validación de licencia online con gracia offline, dejando el motor remoto como evaluación futura si se requiere mayor control antipiratería o actualizaciones instantáneas). Modelo orientado a **licencia accesible mensual o anual** (referencia orientativa: COP 19.900-24.900/mes o ~COP 149.000/año) con actualizaciones incluidas y soporte remoto estándar acotado en horario laboral (transparentando que usa WhatsApp Web y requiere PC encendido; soporte 24/7 o cambios de infraestructura quedan fuera). Registrar como idea futura post-MVP la lectura/verificación de pagos electrónicos. Definir luego proveedor de pago, distribución del instalador, clave firmada (ej. Ed25519) ligada a instalación/equipo, revocación/reemisión y política de reembolsos/cambio de PC. No usar DRM frágil; combinar instalador firmado (Fase 6) + activación de licencia como fase separada.
- **Tradeoff tokens (IMPORTANTE):** transición mantiene `tokens.json` para CLI; desktop usa `tokens.enc` cifrado. Antes de publicar: `SERESTA_DELETE_PLAIN_TOKENS=1` y validar solo `tokens.enc`.
- **Límites de propiedad (AGENTS, Etapa 2):** no tocar `packages/core/src/nlp/` ni `packages/core/src/conversation/`; no tocar `apps/intermediario/` ni `docs/PLAN_TRABAJO_SERESTA_INTERMEDIARIO.md`. Zona compartida coordinar: `packages/core/src/types.ts`, `packages/core/src/config/load-config.ts`, `packages/core/src/messaging/whatsapp-connector.ts`, `package.json`, `AGENTS.md`, `README.md`.
- **Recordatorios:** no ejecutar WhatsApp/Calendar reales sin autorización explícita; no correr runtime y `tests/whatsapp-web/message-test.ts` en paralelo; revisar `git status --short` antes de editar.

### Mapa de rutas actuales (guía rápida, Etapa 2)

> Las entradas del registro anteriores al 2026-12-18 conservan rutas pre-Etapa-2 (`src/...`, `tests/runtime|desktop|connectors`) como historial; el código real está en estas rutas.

| Área | Ruta actual |
|---|---|
| Runtime Local | `apps/local/src/runtime/local-runtime.ts`, `apps/local/src/runtime/app-paths.ts` |
| Entrada CLI/runtime | `apps/local/src/index.ts` |
| Escritorio main/preload | `apps/local/src/desktop/main/`, `apps/local/src/desktop/preload/preload.cjs` |
| Escritorio renderer | `apps/local/src/desktop/renderer/` (vistas en `views/`, componentes en `components/`, modelo en `config-model.ts`, asistente en `first-run.ts` + `components/FirstRunWizard.tsx`) |
| IPC compartido | `apps/local/src/desktop/shared/ipc.ts` |
| Conectores Local | `apps/local/src/connectors/whatsapp/`, `apps/local/src/connectors/google-calendar/` |
| Storage SQLite Local | `apps/local/src/storage/` |
| Consolas/manual | `apps/local/src/console/` |
| Pruebas Local | `tests/local/` (`desktop/`, `runtime/`, `connectors/`, `google-calendar/`) |
| Núcleo puro (solo lectura/coordinar) | `packages/core/src/` |
| Pruebas núcleo/arquitectura | `tests/core/`, `tests/architecture/` |
| Docs de esta línea | `docs/PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md`, `docs/local-desktop/` |

### Prevenciones y decisiones de coordinación (orquestador)

- **Etapa 2 completada (18/12/2026):** el código de Seresta Local ahora vive en
  `apps/local/src/` (incluidos los 5 adaptadores SQLite en
  `apps/local/src/storage/`), sus pruebas en `tests/local/` y el núcleo puro en
  `packages/core/src/`. Usar las nuevas rutas al retomar la Fase 5.
- **Soporte multi-rubro en UI (asignado a Fase 5, tras contrato del Núcleo — 18/12/2026):**
  cuando el agente del Núcleo publique
  `packages/core/src/config/business-profiles.ts` y
  `tipoNegocio`/`etiquetaProfesional` en `types.ts` y `load-config.ts`:
  (1) agregar selector de «Tipo de negocio» (Barbería, Peluquería/Estilistas,
  Uñas, Estética/Spa, Odontología, Consultorio/Salud, Otro con etiqueta
  personalizada singular/plural) en `FirstRunWizard.tsx` y `ConfigView.tsx`,
  precargando servicios sugeridos editables del perfil;
  (2) adaptar las etiquetas visibles de `Sidebar.tsx`, `BarbersView.tsx` y
  `DashboardView.tsx` para mostrar «Equipo» o la etiqueta dinámica del rubro en
  lugar de «Barberos» fijo, sin renombrar `barberId` ni romper `negocio.json`
  previos.

- **Frontera con el Núcleo (`packages/core/src/`):** la auditoría end-to-end de `barberId` en el Núcleo ya cerró el 06/12/2026 (incluyendo el uso de `getBarberForExistingReservation` en `cancellation-flow.ts`). Mantener vigente la regla estricta de no editar `packages/core/src/nlp/` ni `packages/core/src/conversation/` desde el frente Local.
- **Deuda técnica en `packages/core/src/config/load-config.ts`:** el refactor de `parseClosures` parametrizado sin `any` ya quedó resuelto el 08/12/2026 (`tests/core/config/load-config.test.ts` 26/26 OK).
- **Política de scope OAuth de Google Calendar (verificada con documentación oficial y aprobada por el PO):**
  - `https://www.googleapis.com/auth/calendar.app.created` permite CRUD completo de calendarios secundarios creados por la app y sus eventos, pero **no** permite llamar a `acl.insert` (compartir automáticamente por email) ni listar calendarios preexistentes.
  - Dado que el producto requiere crear calendarios por barbero y compartirlos automáticamente por ACL, se aprueba el uso de:
    - **`https://www.googleapis.com/auth/calendar`** (scope amplio, ya configurado en `src/connectors/google-calendar/google-calendar-auth.ts`) si el asistente también lista/vincula calendarios preexistentes de la cuenta; o
    - **`calendar.app.created` + `calendar.acls`** como alternativa más estrecha si el flujo solo administra calendarios creados por Seresta y los comparte por ACL (sin acceder al calendario personal del propietario).
  - Documentar el alcance elegido en el consentimiento de la UI y su impacto en la verificación OAuth de Google antes de superar los 100 usuarios.
- **Árbol compartido y timeout en pruebas:** revisar `git status --short` antes de editar (Núcleo e Intermediario trabajan en paralelo en el mismo árbol); si `tests/core/conversation/coordinator.test.ts` presenta timeout intermitente en suite completa, comprobar con `npx vitest run --maxWorkers=4`.
- **Navegador de WhatsApp (decisión Opción A):** aplicar en `apps/local/src/connectors/whatsapp/whatsapp-web-connector.ts` y `apps/local/src/desktop/main/desktop-runtime-service.ts`: usar `headless: true` por defecto en escritorio (dejando la ventana visible solo para modo diagnóstico) y detectar Microsoft Edge o Google Chrome instalado en el equipo (`executablePath`) con fallback seguro al Chromium empaquetado si no existen. Mantener `LocalAuth` en su perfil aislado (nunca el perfil personal del usuario) y conservar la apertura de Google Calendar en el navegador predeterminado del sistema (`shell.openExternal`).

- **Tokens OAuth Google (transición desktop/CLI, IMPORTANTE):** en desktop los tokens se guardan cifrados con `safeStorage` en `.google_auth/tokens.enc` (preferido al cargar). Durante la fase de pruebas se mantiene también `tokens.json` plano para compatibilidad con CLI (`npm start` / `npm run calendar:auth`), por lo que se puede probar en ambos. **Antes de la primera versión pública**: activar limpieza del plano con `SERESTA_DELETE_PLAIN_TOKENS=1` (o hacer el borrado por defecto), verificar que desktop funcione solo con `tokens.enc`, y no distribuir `.google_auth/tokens.json`. Nunca subir tokens al repo.
- **Política de baja/eliminación de barbero y calendario (aprobada por el PO):** siempre decisión explícita del dueño, nunca automática. (1) **Desactivar (archivar):** no borra el calendario ni sus eventos; deja de ofrecerlo para nuevas citas, conserva `googleCalendarId` para que las citas confirmadas sigan siendo cancelables y puede ofrecer opcionalmente revocar el acceso compartido (ACL) del barbero. (2) **Eliminar permanentemente:** primero comprobar citas futuras confirmadas y bloquear/exigir resolverlas antes de borrar; sin citas futuras, mostrar una opción explícita **desmarcada por defecto** para que el dueño elija conservar el calendario (recomendado) o eliminarlo definitivamente en Google Calendar (con advertencia de acción irreversible). Si existen reservas históricas en SQLite, conservar el registro archivado sin cascada destructiva.
- **2026-12-22 — Fase 5 (UI/IPC integración: migración + copias + multi-rubro)**
  - **Qué se hizo:** se conectó la UI de Fase 5 al backend existente: `App.tsx` consulta `migration:get-offer` al abrir, muestra `MigrationModal` cuando hay oferta pendiente (decisión explícita copiar/omitir, sin sobrescribir), y tras aplicar u omitir recarga config e intenta iniciar el runtime si la config ya es válida. Se agregó `BackupsView` (crear copia local, exportar, listar, restaurar con confirmación y aviso de runtime detenido; refresca lista/config) y navegación `Copias` en `Sidebar`/`tour`/`SerestaCompanion`. Se añadió CSS de migración/backups con tokens existentes. Se completó el pulido multi-rubro visible en renderer (textos de equipo/negocio/rubro, labels dinámicos en FirstRun/Config/Connections/Help/Dashboard/Barbers/status) sin renombrar `barberId` ni claves de config. Se añadieron pruebas puras `tests/local/desktop/data-copy.test.ts` y `tests/local/desktop/legacy-migration.test.ts`.
  - **Archivos:** `apps/local/src/desktop/renderer/{App.tsx,api.ts,data-copy.ts,tour.ts,config-model.ts,status-copy.ts}`, `components/{Sidebar.tsx,MigrationModal.tsx,SerestaCompanion.tsx,FirstRunWizard.tsx,ConnectionGuides.tsx}`, `views/{BackupsView.tsx,BarbersView.tsx,ConfigView.tsx,ConnectionsView.tsx,DashboardView.tsx,HelpView.tsx}`, `styles/views.css`, `docs/local-desktop/{seguridad-ipc.md,rutas-de-datos.md}`, `tests/local/desktop/{data-copy.test.ts,legacy-migration.test.ts}`, `docs/PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md`.
  - **Validaciones ejecutadas:** `npx vitest run tests/local/desktop/data-copy.test.ts tests/local/desktop/legacy-migration.test.ts --maxWorkers=4` (7/7) OK; `npx vitest run tests/local --maxWorkers=4` (17 archivos, 101 pruebas) OK; `npx vitest run --maxWorkers=4` (77 archivos, 1053 pruebas) OK; `npm run build` OK; `npm run build:desktop` OK; `git diff --check` sin errores de whitespace/conflicto (solo avisos LF->CRLF esperados en Windows). No se ejecutó Electron/WhatsApp/Calendar real.

