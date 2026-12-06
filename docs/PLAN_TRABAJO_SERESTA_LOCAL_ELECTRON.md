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
- No tocar NLP ni flujos conversacionales (`src/core/nlp/`,
  `src/core/conversation/`): los trabaja otro agente.
- No eliminar ni degradar `whatsapp-web.js`, `LocalAuth` ni la bandeja SQLite.

### Modularidad
- `src/core/` no importa Electron, WhatsApp, `googleapis`, SQLite ni rutas del SO.
- Electron vive en un módulo propio (propuesta: `src/desktop/` con
  `main/`, `preload/`, `renderer/`), sin lógica de negocio.
- El runtime se **reutiliza**, no se duplica: extraer de `src/index.ts` una
  función de composición (`createLocalRuntime(options)`) con
  `start()`/`stop()`/eventos de estado, y que `src/index.ts` y Electron la usen.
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
6. **WhatsApp/Chromium:** headless por defecto en la app instalada (ventana
   visible solo en modo diagnóstico). QR generado en el proceso principal como
   data URL PNG (librería `qrcode`) enviado al renderer por IPC; no se guarda en
   disco ni en logs. Reutilizar el Chromium de Puppeteer empaquetado (sin
   descargas para el cliente); documentar el peso del instalador y evaluar
   Chrome/Edge del sistema solo si el tamaño es un problema.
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

### Estado para retomar

- **Completado:** Fases 0-3 base; Fase 4 en avance sustancial: UI/UX (Seresta, acciones rápidas, editor en ventana, feedback/anti-jitter), configuración multi-barbero (barberos con calendario/enlace, email, `serviceIds`, horario y cierres por barbero, activar/desactivar y "hoy no trabaja"), provisión de calendarios faltantes, `negocio.json` pendiente para auto-creación, parser/runtime toleran estado pendiente, recuperación/recreación de calendario de barbero ante 404 en runtime, errores Calendar 401/403/404 accionables, cancelación por calendario de barbero con fallback legado, y callback OAuth con página HTML clara. Scope Calendar ampliado (requiere reautorización).
- **Atención - alcance multi-barbero:** enrutado por `barberId` y uso de calendario por barbero cubiertos en flujos principales/núcleo y cancelación, pero falta auditar de punta a punta todas las rutas (crear/confirmar/reintentar/reagendar, reservas legadas sin `barberId`, cambio de barbero, fallos parciales) y el contrato con el núcleo conversacional para selección obligatoria/disponibilidad por barbero (no tocar NLP).
- **Problema conocido (Chromium/WhatsApp):** pestañas/sesiones duplicadas al reabrir pueden detener el sistema si se elige sesión anterior. Mitigar: una sola instancia y cerrar ventanas previas de WhatsApp/Chromium; usar sesión activa. Afinar de forma segura después.
- **Cómo continuar (Fase 4, prioridad):**
  1. **Hardening end-to-end `barberId`/calendarios:** revisar rutas de reserva y almacenamiento para calendario/evento correcto, recuperación clara si falta/inaccesible (incl. principal/legado), y compartir permisos por barbero según resultado.
  2. **Calendarios y setup:** integrar provisión/verificación en primer arranque/asistente, detectar calendario eliminado/no encontrado con acciones guiadas en UI, y manejar permisos/scope insuficiente.
  3. **OAuth Calendar in-app multi-barbero:** navegador del sistema + loopback, PKCE/`state`, tokens en `userData` cifrados con `safeStorage`, selección/validación de calendarios/cuenta, `invalid_grant`, desconexión/revocación y permisos mínimos.
  4. **Acciones/editor por barbero y primera ejecución:** completar UX de servicios/horarios/disponibilidad, archivar/baja segura con política sin cascada destructiva, asistente inicial e importación/migración segura a `userData`.
  5. **Coordinación conversación:** contrato `barberId` y agenda por barbero en todos los escenarios (coordinar con responsable de núcleo conversacional).
- **Pendientes arrastrados:** smoke Playwright simulado, bandeja/cierre a bandeja e "Iniciar con Windows", estrategia de Chromium/empaquetado para real, migración/backups (Fase 5), instalador/actualizaciones/firma (Fase 6), timeout intermitente `tests/core/conversation/coordinator.test.ts`.
- **Recordatorios:** no ejecutar WhatsApp/Calendar reales sin autorización explícita; no correr runtime y `tests/whatsapp-web/message-test.ts` en paralelo; no tocar NLP/conversación/Intermediario (`spikes/`, `PLAN_TRABAJO_SERESTA_INTERMEDIARIO.md`); no revertir ni formatear cambios ajenos; `git status --short` antes de editar.

### Prevenciones y decisiones de coordinación (orquestador)

- **Frontera con el Núcleo (`src/core/`):** el avance del 17/nov tocó `src/core/conversation/cancellation-flow.ts`, `src/core/booking/barber-policy.ts` y `src/core/types.ts`. No volver a modificar `src/core/nlp/` ni `src/core/conversation/`; el agente del Núcleo tiene como prioridad inmediata la auditoría end-to-end de `barberId` y unificar la búsqueda en `cancellation-flow.ts` reutilizando `getBarberForExistingReservation`.
- **Deuda técnica detectada en `src/config/load-config.ts` (corregir en Fase 4):** en `parseBarbers` (al parsear `cierres` por barbero, líneas 415 y 423) se usaron casts `(c as any)` —incumpliendo la regla estricta de no usar `any`— y falta validar la existencia real de la fecha calendario (p. ej. rechazar `2026-02-31`), a diferencia de `parseClosures`. Reutilizar `parseClosures` parametrizando el nombre del campo para eliminar `any` y evitar duplicación.
- **Política de scope OAuth de Google Calendar (verificada con documentación oficial y aprobada por el PO):**
  - `https://www.googleapis.com/auth/calendar.app.created` permite CRUD completo de calendarios secundarios creados por la app y sus eventos, pero **no** permite llamar a `acl.insert` (compartir automáticamente por email) ni listar calendarios preexistentes.
  - Dado que el producto requiere crear calendarios por barbero y compartirlos automáticamente por ACL, se aprueba el uso de:
    - **`https://www.googleapis.com/auth/calendar`** (scope amplio, ya configurado en `src/connectors/google-calendar/google-calendar-auth.ts`) si el asistente también lista/vincula calendarios preexistentes de la cuenta; o
    - **`calendar.app.created` + `calendar.acls`** como alternativa más estrecha si el flujo solo administra calendarios creados por Seresta y los comparte por ACL (sin acceder al calendario personal del propietario).
  - Documentar el alcance elegido en el consentimiento de la UI y su impacto en la verificación OAuth de Google antes de superar los 100 usuarios.
- **Árbol compartido y timeout en pruebas:** revisar `git status --short` antes de editar (Núcleo e Intermediario trabajan en paralelo en el mismo árbol); si `tests/core/conversation/coordinator.test.ts` presenta timeout intermitente en suite completa, comprobar con `npx vitest run --maxWorkers=4`.