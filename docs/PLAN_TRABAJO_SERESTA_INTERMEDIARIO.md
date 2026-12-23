# Plan de trabajo: Seresta Intermediario

**Última actualización:** 22 de diciembre de 2026
**Estado:** Fases 0 (08/12) y 1 (15/12) **cerradas y aprobadas** · **Etapa 2 monorepo** completada (18/12).
**Plataforma elegida:** Cloudflare Workers Paid + D1 + Queues · Google Calendar REST · WhatsApp Cloud API.
**Trabajo activo en paralelo:** Carril A (**BSUID + Fase 2**) y Carril B (**Fase 3**).

**Meta MVP:** un propietario en Colombia se registra en `app.seresta.iqfeedex.bond`, configura local, barberos, servicios y horarios, conecta Google Calendar, comparte el enlace/QR central de Seresta y recibe citas en el calendario de cada trabajador. Los clientes consultan, agendan (**100 % en WhatsApp, priorizando WhatsApp Flows**) y cancelan sin cruce de datos entre locales, manteniendo **Seresta Local** intacto.

---

## 1. Trabajo en paralelo: 2 carriles y reglas anti-choque

| Carril / Responsable | Propiedad exclusiva (carpetas) | Fases |
|---|---|---|
| **Carril A — Motor, WhatsApp, BSUID, Flows y Agenda** (GitHub Copilot) | `apps/intermediario/src/messaging/`, `apps/intermediario/src/engine/` (reorganizando progresivamente los archivos actuales de `apps/intermediario/src/`), `tests/intermediario/` (pruebas de motor/mensajería/D1) | Inmediata (**BSUID**), Fase 2, Fase 5, Fase 6, Fase 7 |
| **Carril B — Portal Propietarios, Auth, OAuth Web y Planes** (Antigravity) | `apps/intermediario/portal/` (frontend estático), `apps/intermediario/src/portal-api/` (API HTTP del portal), `tests/intermediario/portal/` | Fase 3, Fase 4, Fase 8 |
| **Zona compartida** (coordinar en el Buzón antes de editar) | `apps/intermediario/src/shared/` (`env.ts`, `contracts.ts`, `token-crypto.ts`), `apps/intermediario/src/index.ts` (router mínimo por prefijo), `apps/intermediario/wrangler.*.jsonc`, `apps/intermediario/package.json`, `packages/core/src/`, `AGENTS.md` | Ambas (en cambios puntuales) |

### Reglas obligatorias para ambos carriles

- **Migraciones D1 sin colisión:** usar `YYYYMMDD_motor_<nombre>.sql` (Carril A) y `YYYYMMDD_portal_<nombre>.sql` (Carril B) en lugar de números correlativos (`0005_`).
- **Aislamiento de productos:** prohibido modificar `apps/local/`, `tests/local/`, `docs/PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md` o `packages/core/src/` sin coordinar. `tests/architecture/module-boundaries.test.ts` valida estas fronteras dentro de `npm test`.
- **Seguridad y entorno real:** cero secretos, tokens o PII en código, logs, tests o commits. Prohibido desplegar, aplicar migraciones remotas o llamar a Meta/Google reales en pruebas automáticas sin autorización explícita.
- **Definition of Done por incremento:** `npm run build`, `npx vitest run --maxWorkers=4`, `npm --prefix apps/intermediario run webhook:staging:dry-run` y `git diff --check` en verde.

---

## 2. Contratos compartidos entre Carril A y Carril B (Fuente Única de Verdad)

### Dominios y prefijos HTTP oficiales

| Dirección | Contenido / Enrutamiento | Carril |
|---|---|---|
| `iqfeedex.bond` | Empresa, servicios, portafolio y contacto | Sitio externo |
| `seresta.iqfeedex.bond` | Presentación comercial de SERESTA, planes y demo | Sitio / estático |
| `app.seresta.iqfeedex.bond` | Inicio de sesión y panel web de negocios (`portal/`) | Carril B |
| `api.seresta.iqfeedex.bond` | `/webhook` y `/flows/*` → **Carril A** · `/api/*` y `/oauth/*` → **Carril B** | Ambos (router mínimo en `src/index.ts`) |

### Bindings, variables y secretos oficiales (`apps/intermediario/src/shared/env.ts`)

Ningún agente puede leer o inventar nombres fuera de esta tabla; para añadir uno nuevo, proponerlo primero en el **Buzón (sección 7)**.

| Nombre exacto | Tipo | Uso / Alcance |
|---|---|---|
| `DB` | Binding D1 | Base de datos `seresta-webhook-staging` / producción |
| `META_WEBHOOK_VERIFY_TOKEN` | Secret | Verificación GET `/webhook` |
| `META_APP_SECRET` | Secret | Firma HMAC `X-Hub-Signature-256` del POST `/webhook` |
| `WHATSAPP_PHONE_NUMBER_ID` | Secret | ID del número central en Cloud API |
| `WHATSAPP_ACCESS_TOKEN` | Secret | Token bearer de Graph API |
| `WHATSAPP_GRAPH_API_VERSION` | Var | Versión Graph API (`v25.0` o superior compatible con `recipient`) |
| `TEST_SENDER_ID` | Secret | Solo staging: remitente permitido en el piloto |
| `ENABLE_BSUID_PINGER_ECHO` | Var | Staging/validación Meta (`"true"` habilita eco a `@meta.bsuid.pinger`) |
| `GOOGLE_OAUTH_CLIENT_ID` | Secret | Cliente OAuth Web de Google Cloud |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Secret | Secreto del cliente OAuth Web |
| `GOOGLE_REFRESH_TOKEN` | Secret | Solo piloto staging (en Fase 4 pasa a tokens cifrados por negocio en D1) |
| `TOKEN_ENCRYPTION_KEY` | Secret | Clave AES-GCM para `owner_google_tokens` (via `src/shared/token-crypto.ts`) |
| `CUSTOMER_LOOKUP_HMAC_SECRET` | Secret | Clave HMAC >= 32 bytes para seudonimización de clientes |
| `PORTAL_SESSION_SECRET` | Secret | Firma/sesión de propietarios en `app.seresta.iqfeedex.bond` |
| `PORTAL_BASE_URL` | Var | URL base del portal (ej. `https://app.seresta.iqfeedex.bond`) |
| `API_BASE_URL` | Var | URL base del backend/callbacks (ej. `https://api.seresta.iqfeedex.bond`) |

### Tablas D1 y propiedad de lectura/escritura

| Tabla D1 | Escribe | Lee | Notas |
|---|---|---|---|
| `business_directory` | **Carril B** (validado con `parseBusinessConfig`) | **Carril A** | Optimizar búsqueda indexada por `routing_code` (evitar scan de activos) |
| `owner_google_tokens` | **Carril B** (cifrado con `token-crypto.ts`) | **Carril A** (mismo helper) | Nunca guardar ni loguear refresh tokens en claro |
| `owner_activation_codes` | **Carril B** (código aleatorio, 1 uso, TTL) | **Carril A** (valida/consume al llegar el mensaje prellenado) | Verifica que el remitente coincida con el teléfono declarado |
| `tenant_plan_limits` / `tenant_usage` | **Carril B** (plan) / **Carril A** (uso) | Ambos | Fase 8: topes mensuales de citas/mensajes y recargas |
| `webhook_messages`, `incoming_messages`, `conversations`, `reservations`, `customer_identities`, `last_business_by_customer`, `business_selection_by_customer` | **Carril A** | **Carril A** | Exclusivas del motor y mensajería |
| `owner_accounts`, `owner_sessions`, `oauth_states` | **Carril B** | **Carril B** | Exclusivas del portal/auth/OAuth |

---

## 3. Reglas de negocio, BSUID y costos vigentes

### Alcance de producto y Google Calendar
- **Mercado, multi-rubro y rol:** Colombia (`America/Bogota`); solo rol **propietario** en el portal MVP (sin secretaria/admin). Seresta es **multi-rubro** (barberías, peluquerías, uñas, estética, odontología, consultorios u otro con etiqueta personalizada), configurado mediante `tipoNegocio`/`etiquetaProfesional` y `packages/core/src/config/business-profiles.ts`. **Fuera del MVP:** reprogramación, aprobación manual por barbero, avisos directos a trabajadores, registro 100 % por WhatsApp y números propios por negocio.
- **Google Calendar:** 1 cuenta Google por propietario con un calendario secundario por trabajador (el dueño comparte permisos desde Google). Cuota gratuita de 1 M req/día; scopes *sensitive* (sin auditoría CASA).
  - **Scopes verificados:** `calendar.app.created` permite CRUD de calendarios secundarios creados por la app y sus eventos, pero **no** cubre `acl.insert`. Para compartir por ACL automáticamente: usar `calendar.app.created` + `calendar.acls` (si solo gestiona calendarios creados por Seresta) o `https://www.googleapis.com/auth/calendar` (si también vincula calendarios preexistentes), contemplando la verificación OAuth correspondiente.
- **Baja segura de trabajador y calendario (aprobada):** nunca borrar un calendario automáticamente.
  - *Desactivar (archivar):* conserva calendario, eventos y referencia para mantener cancelaciones vigentes e historial (opcional: ofrecer revocar su ACL).
  - *Eliminar permanente:* bloquear/exigir resolver citas futuras confirmadas primero; sin citas futuras, mostrar opción explícita **desmarcada por defecto** para conservar (recomendado) o eliminar definitivamente en Google Calendar (con advertencia de irreversibilidad). Sin cascadas destructivas.

### Identidad oficial Meta BSUID (doble clave opcional — 18/12/2026)
- **Principio:** teléfono y BSUID son **claves opcionales e independientes** bajo un `customer_key` estable: un cliente puede vivir con **solo teléfono**, **solo BSUID** o **ambos vinculados**.
- **Webhook entrante (`field: "messages"`):** extraer `messages[].from_user_id`, `contacts[].user_id`, `contacts[].parent_user_id`, `contacts[].profile.username` (sin `@`) y `messages[].from` / `contacts[].wa_id` (pueden omitirse; validar `^\+?\d{7,15}$` antes de poblar `phoneNumber`).
- **Salida `POST /{version}/{phone-number-id}/messages`:** usar `"recipient": "<BSUID>"` (sin `"to"`) para BSUID; `"to": "<numero>"` (sin `"recipient"`) para teléfono (si van ambos, Meta prioriza `"to"`).
- **Esquema durable (`customer_identities`):** `customer_key TEXT PRIMARY KEY`, `bsuid TEXT UNIQUE`, `parent_bsuid TEXT`, `phone_key TEXT UNIQUE` (HMAC) con `CHECK (bsuid IS NOT NULL OR phone_key IS NOT NULL)`. Procesar el webhook `user_id_update` (`previous_user_id` → `user_id`) para no fragmentar historial.
- **Sin teléfono en reserva (Fase 6):** si un usuario BSUID no entrega teléfono, solicitar y validar `customerPhone` antes de confirmar la cita, manteniendo `contactId` intacto.

### Enrutamiento, citas y privacidad
- **Selección de local:** enlace `wa.me` con código público separado de `businessId`; entrada libre busca por nombre + ciudad + confirmación explícita; último local confirmado se recuerda 30 días (HMAC) y siempre pide confirmación.
- **Límites globales entre locales:** **máx. 3 citas creadas/día** por cliente (cancelar no devuelve cupo) y **máx. 3 citas futuras activas** (cancelar sí libera). Plazo límite de cancelación configurable por local (Fase 6).
- **Privacidad (UC-14):** al pedir borrado, eliminar perfil/asociación en Seresta y conservar solo el contador diario seudonimizado hasta el fin del día de negocio; los eventos de Calendar permanecen intactos y se informa al cliente. Retención de IDs de webhook: **8 días** (cubre reintentos de 7 días de Meta).

### Estrategia de costos (15/12/2026)
- **Cloudflare Workers Paid (USD 5/mes) + D1 + Queues:** una sola app Worker y una sola D1 multi-local indexada por `businessId`, portal servido como Static Assets y un solo Cron global/minuto (cubre ~1–150 barberos). No cambiar de hosting: >90 % del costo variable es Meta.
- **Tarifa Meta Colombia (1.000 msgs servicio gratis/mes compartidos en el número central):** oct/2026 = USD 0,0008 (COP 2,95); **desde 1/ene/2027 ≈ USD 0,0020 (≈ COP 7,60/msg)** en servicio y utilidad. Marketing = COP 46,02. **Reacciones emoji = gratuitas.**
- **WhatsApp Flow-First (prioritario MVP):** agendar/consultar/cancelar 100 % en WhatsApp usando Flows (pantallas y endpoint sin cobro de Meta, ~2 msgs Meta/cita frente a 8–10 en texto), manteniendo texto compacto como respaldo.
- **Palancas de ahorro obligatorias:**
  1. En el plan económico, notificación push gratuita de **Google Calendar** al propietario/barbero (aviso por WhatsApp al dueño reservado a planes superiores).
  2. **Reacciones emoji gratuitas** para cortesías/acuses («Gracias», «Listo»).
  3. **Sin despedida paga a los 10 min:** cerrar/limpiar el borrador silenciosamente en D1 + Cron.
  4. **Topes mensuales de citas/mensajes por plan + recargas** (nunca ilimitado en el número central; referencia orientativa Plan Inicio: ~COP 29.900/mes, 2 barberos, ~400 citas/mes).
- **Ruta futura post-MVP (no implementar aún):** (a) **Meta Tech Provider** (Embedded Signup + WhatsApp Coexistence → 1.000 msgs gratis/mes por negocio y costo Meta = COP 0); (b) lectura de pagos electrónicos; (c) plan superior por llamada con IA generativa económica (ej. Gemini Flash) como canal separado del núcleo NLP.

---

## 4. Hoja de ruta activa (Fases 2 a 9)

| Fase / Tarea | Carril | Objetivo y alcance concreto | Aceptación / Restricción clave |
|---|---|---|---|
| **Inmediata · BSUID** | **A** | **Implementado en código y pruebas (18/12):** helper `sender-identity.ts`, lectura de `contacts[]`, respuesta directa al pinger con `"recipient"` y flag desactivado por defecto; errores Meta exponen solo códigos numéricos sanitizados. No despliegue ni llamada real a Meta. | 71 pruebas del Intermediario, build y dry-run pasan. La prueba manual del pinger sigue pendiente de autorización explícita. |
| **Fase 2 · Límites multi-local** | **A** | **En curso:** composición en `apps/intermediario/src/engine/intermediary-engine.ts`; el Worker de staging selecciona este camino solo con `CUSTOMER_LOOKUP_HMAC_SECRET` y conserva el allowlist de prueba. El engine resuelve el negocio por conversación; el enlace genérico consulta el índice único de `routing_code`, y texto que puede nombrar otro local conserva la validación del directorio completo. Los contratos D1 están centralizados en `src/shared/contracts.ts` y reexportados desde `index.ts` para compatibilidad. Falta completar la verificación real aprobada. | Prueba D1 concurrente para dos locales del mismo contacto; `packages/core/` 100 % puro; Local intacto. Fase 5 añadirá inbox/outbox durable a esta ruta. |
| **Fase 3 · Portal base y cuenta** | **B** | Auth del propietario (separada de Google OAuth), portal móvil-primero (`portal/` + `src/portal-api/`): alta **multi-rubro desde el día 1** con selector de `tipoNegocio` (servicios sugeridos y etiquetas dinámicas vía `packages/core/src/config/business-profiles.ts`), CRUD local/equipo/servicios/precios/horarios multi-tramo guardado en `business_directory.config_json` (`parseBusinessConfig`), baja segura, enlace `wa.me`/QR y estados visibles de integración. | Aislamiento estricto server-side por propietario; sin tokens Google aún; extensible para Fases 4 y 8. |
| **Fase 4 · OAuth Google web** | **B** (+ helper compartido) | OAuth web con `state` + PKCE, creación/gestión de calendarios secundarios por trabajador, tokens cifrados AES-GCM en `owner_google_tokens` (`src/shared/token-crypto.ts`), refresh, revocación y reconexión. | Cero tokens en texto plano/logs; error de Calendar bloquea confirmaciones falsas. |
| **Fase 5 · WhatsApp productivo y Flows** | **A** | Firma HMAC, inbox/outbox durable con Queues/reintentos/cuarentena, alta propietario vía `owner_activation_codes`, **prototipo y flujo WhatsApp Flow-First** + respaldo por texto + reacciones emoji + `customer_identities` + `user_id_update`. | Duplicados no repiten efectos; entrega saliente documentada como al menos una vez; tests sin llamar a Meta. |
| **Fase 6 · Agenda multi-tenant MVP** | **A** | Reutilizar `packages/core/src/` (sin fork) para consultas, reservas y cancelaciones; revalidación previa en Calendar; límites globales atómicos (3/día y 3 futuras activas); plazo cancelación configurable; captura/validación de `customerPhone` si falta (BSUID). | Cuarta cita diaria bloqueada entre locales; solo confirma tras escribir en Calendar. |
| **Fase 7 · Expiración y recuperación** | **A** | Vencimiento durable a 10 min en D1 + Cron (**limpieza silenciosa sin despedida paga**), validación de vencimiento al recibir mensaje aunque el Cron se retrase, manejo de cola fallida/cuarentena y UX accesible Flow/texto. | Sobrevive reinicios; nunca `setTimeout` en memoria como fuente única. |
| **Fase 8 · Planes, pagos y consumo** | **B** (+ hooks **A**) | Planes con topes mensuales, checkout sandbox, webhook de pago firmado e idempotente (activación solo server-side + alta WhatsApp), vista de plan/consumo/recargas en portal. | Sin cobros reales ni datos de tarjeta en Seresta durante pruebas; contadores desde eventos reales. |
| **Fase 9 · Piloto y lanzamiento** | **Ambos** | DNS/SSL en `iqfeedex.bond` / `seresta.iqfeedex.bond` / `app.seresta.iqfeedex.bond` / `api.seresta.iqfeedex.bond`, verificación OAuth Google, privacidad/retención (UC-14 e IDs 8 días), backups/alertas/tope gasto Cloudflare y piloto controlado. | Gates de Meta/Google/privacidad aprobados; rollback demostrado; cero secretos/PII en repo. |

---

## 5. Casos de uso del MVP (UC-01…UC-14)

| ID | Carril / Fase | Flujo y criterio clave |
|---|---|---|
| **UC-01** | B / F3 | Propietario registra local, trabajadores, horarios y servicios con validación por campo y aislamiento. |
| **UC-02** | B / F4 | Propietario conecta Google; se crea un calendario por trabajador; revocación bloquea confirmaciones falsas. |
| **UC-03** | B / F4 | Propietario gestiona en Google qué permisos comparte con trabajadores o secretaria. |
| **UC-04** | B / F3, A / F5 | Propietario copia enlace `wa.me` o descarga QR con código público del local. |
| **UC-05** | A / F5 | Cliente llega desde enlace; se resuelve el local exacto (código inválido/inactivo nunca adivina). |
| **UC-06** | A / F5 | Cliente sin enlace busca por nombre; con homónimos pide ciudad y confirmación explícita. |
| **UC-07** | A / F5 | Cliente recurrente recibe propuesta del último local confirmado (30 días, HMAC) y confirma antes de enrutar. |
| **UC-08** | A / F6 | Cliente agenda (Flow-First o texto) con trabajador; revalida Calendar y crea un único evento al confirmar. |
| **UC-09** | A / F6 | Cliente consulta servicios/precios/disponibilidad sin crear evento ni consumir cupo diario. |
| **UC-10** | A / F6 | Cliente cancela cita confirmada según plazo del local; elimina evento en Calendar. |
| **UC-11** | A / F7 | Borrador abandonado por 10 min se cierra y limpia silenciosamente en D1 (sin evento provisional ni despedida paga). |
| **UC-12** | A / F6 | Límites globales atómicos: máx. 3 citas creadas/día (cancelar no repone) y 3 futuras activas (cancelar sí libera). |
| **UC-13** | A / F5, F7 | Webhook duplicado o reinicio no duplica reserva ni cupo (entrega saliente al menos una vez documentada). |
| **UC-14** | Ambos / F9 | Cliente pide borrar datos: elimina perfil/asociación en Seresta, conserva solo contador diario hasta fin del día; no borra Calendar. |

---

## 6. Referencia de emergencia y staging

- **Staging desplegado (piloto secuencial, NO producción):** `https://seresta-webhook-staging.iqdevtech.workers.dev` · config: `apps/intermediario/wrangler.webhook-staging.jsonc`.
- **D1 staging:** `seresta-webhook-staging` (`a95d8f4f-bb07-4906-af5a-fbd9fc039268`) · migraciones `0001–0004` aplicadas (solo `TEST_SENDER_ID`, `waitUntil` sin recuperación multiusuario).
- **Incidente previo ya resuelto:** el 15/12 OAuth devolvió 401 y el calendario general 404 antes de refrescar credenciales; el diagnóstico actual solo registra el código OAuth sanitizado (nunca descripciones ni tokens).
- **Comandos clave:**
  - `npm run build`
  - `npx vitest run --maxWorkers=4`
  - `npx vitest run tests/intermediario`
  - `npm --prefix apps/intermediario run webhook:staging:dry-run`
- **Enlaces:** [AGENTS.md](../AGENTS.md) · [README.md](../README.md) · [apps/intermediario/README.md](../apps/intermediario/README.md) · Skill Meta [SKILL.md](../.github/skills/meta-whatsapp-business/SKILL.md) · Web heredada (`https://iq-devtech.iqdevtech.workers.dev/`, repo `JohanGar-Dev/IQ-DevTech`).

---

## 7. Buzón de comunicación entre agentes (Carril A ↔ Carril B)

**Uso:** máximo 3–5 líneas por nota. Usar `[PENDIENTE]`, `[ACTIVO]` o `[RESUELTO]`. Si un agente necesita cambiar `src/shared/`, una variable de `env.ts`, una tabla compartida o un prefijo HTTP, **lo solicita aquí antes de editar**. No borrar notas activas del otro carril.

- **[ORQUESTADOR → AMBOS · 18/12/2026 · ACTIVO]** Post-Etapa 2 listo en `apps/intermediario/`. Antes de añadir variables nuevas, crear `apps/intermediario/src/shared/env.ts` y `contracts.ts` siguiendo la sección 2. Migraciones nuevas: `YYYYMMDD_motor_<nombre>.sql` (A) y `YYYYMMDD_portal_<nombre>.sql` (B).
- **[CARRIL A · 18/12/2026 · BSUID RESUELTO EN CÓDIGO]** Parser, transporte y eco aislado de `@meta.bsuid.pinger` implementados; flag apagado y validación automática sin llamadas reales. Siguiente prioridad: Fase 2 (contexto multi-local y consulta indexada de `business_directory` por `routing_code`).
- **[PRODUCT OWNER → CARRIL A · 22/12/2026 · AUTORIZADO]** Autorizado el cambio mínimo en `apps/intermediario/src/index.ts` para conectar el webhook de staging con el motor multi-local. Mantener la configuración piloto actual como respaldo; no desplegar ni llamar servicios reales.
- **[CARRIL A → CARRIL B · 22/12/2026 · COORDINACIÓN]** Fase 2 leerá `business_directory` y usará el secreto ya acordado `CUSTOMER_LOOKUP_HMAC_SECRET`. No modificar el esquema que escribe el portal ni `src/shared/contracts.ts` sin coordinar aquí primero.
- **[PRODUCT OWNER → CARRIL A · 22/12/2026 · AUTORIZADO]** Se autoriza crear `src/shared/contracts.ts` para los contratos D1 y migrar imports de Carril A. `index.ts` los reexporta para conservar compatibilidad; no se editaron imports del portal ni archivos propiedad de Carril B.
- **[CARRIL A · 22/12/2026 · FASE 2 EN CURSO]** Engine multi-local conectado al webhook de staging detrás del HMAC secret opcional; sigue limitado a `TEST_SENDER_ID`. La suite de Intermediario (79/79), la suite completa (1053/1053), build y dry-run pasan. Tests sintéticos prueban el índice `routing_code`, conversaciones aisladas en D1 y respuesta por el transporte mock. `git diff --check` del repo reporta un espacio final en un cambio de Carril Local, fuera del alcance de A. No se desplegó ni se llamó a Meta/Google/D1 remotos; la cola durable queda para Fase 5.
- **[PRODUCT OWNER → CARRIL A · 22/12/2026 · CONTEXTO]** Carril B sigue activo; su frontend cubre el proyecto Seresta en general, no solo Intermediario. Carril A puede continuar la Fase 2 en sus rutas exclusivas y coordinar los contratos compartidos cuando sea necesario.
- **[ORQUESTADOR → CARRIL B · 18/12/2026 · ACTIVO]** Carril B está trabajando en el frontend general de Seresta, cuyo alcance abarca más que el portal de Intermediario. La Fase 3 de este producto incluye `apps/intermediario/portal/` + `src/portal-api/` (auth propietario, CRUD local/barberos/servicios/horarios escribiendo `business_directory` validado con `parseBusinessConfig`, enlace `wa.me`/QR); coordinar aquí cualquier campo/secreto nuevo o cambio compartido.
- **[CARRIL A · 18/12/2026 · RESUELTO POR EL PO]** El Product Owner autorizó el cambio mínimo en `apps/intermediario/src/index.ts`; Carril B aún no ha iniciado. El eco `@meta.bsuid.pinger` quedará aislado del motor/Calendar y desactivado por defecto mediante `ENABLE_BSUID_PINGER_ECHO`.
- **[ORQUESTADOR → CARRIL B · 18/12/2026 · ACTIVO]** Soporte multi-rubro (18/12): el agente del Núcleo implementará como Prioridad 1 `packages/core/src/config/business-profiles.ts` y `tipoNegocio`/`etiquetaProfesional` en `types.ts`/`load-config.ts`. Diseñar Fase 3 multi-rubro desde el día 1 consumiendo ese catálogo (sin hardcodear «barbero» en el portal).
- **[CARRIL B · 22/12/2026 · FASE 3 ESQUELETO VALIDADO EN LOCAL]** Esqueleto modular en `src/portal-api/`, `portal/` (React + Motion + `widgets/` + Avatar Guía para las 3 modalidades) y `20261222_portal_foundation.sql` probado manualmente por el PO en `localhost:8788` (sin tocar `business_directory`, `src/index.ts` ni `wrangler.*.jsonc`). **Próxima sesión (feedback PO):** (0) definir sistema visual (tipografía + paleta), tabla/diagramas de flujo de rutas y casos de uso; (1) integrar **Login con Google** en auth global (separando identidad de login vs. permisos OAuth de Calendar); (2) asistente de alta paso a paso con «Continuar» y tarjetas desplegables; (3) menú lateral en Dashboard (configuración por partes, planes, consumos, integraciones); (4) simulador público con escritura libre real.
