# Guía técnica del núcleo conversacional

Referencia principal para cualquier agente que trabaje en `packages/core/src/` (100 % puro: sin SQLite, Electron, WhatsApp Web, Meta, Google ni IA generativa). No reemplaza el código ni sus pruebas; ante una discrepancia, manda el código y se actualiza esta guía.

## Estado actualizado — 18/12/2026

- **Etapa 2 completada (18/12/2026):** núcleo aislado en `packages/core/src/` y pruebas puras en `tests/core/`. Los 5 adaptadores SQLite viven ahora en `apps/local/src/storage/` (pruebas en `tests/local/storage/`).
- **Cerrado:**
  - **Soporte multi-rubro en el núcleo (18/12/2026):** `BusinessType` (`'barberia' | 'peluqueria' | 'unas' | 'estetica' | 'odontologia' | 'consultorio' | 'otro'`, default `'barberia'`) y `StaffLabel` opcionales en `packages/core/src/types.ts` (sin renombrar `barberId`, `collecting-barber` ni `BarberConfig`); perfiles, plantillas de servicios sugeridos, sinónimos de cambio de profesional y `getStaffLabel(business)` en `packages/core/src/config/business-profiles.ts`; validación de `tipoNegocio`/`businessType`, `etiquetaProfesional`/`staffLabel` y alias `profesionales`/`equipo` en `packages/core/src/config/load-config.ts`; adaptación dinámica de prompts, resúmenes, errores y solicitudes de cambio de profesional en todos los flujos conversacionales.
  - Multi-barbero end-to-end (`barberId`) y unificación de `cancellation-flow.ts` con `barber-policy.ts`.
  - Distinción precisa en `outside-hours` (overrun dentro de tramo abierto vs. hora cerrada), sugerencia local de hasta 3 bloques válidos (**0 llamadas extra a Calendar**) y desambiguación automática de horas sin `a. m.`/`p. m.` (`ambiguousTime`).
- **Validación actual:** **58/58 archivos, 946/946 pruebas pasan** en `tests/core`, `tests/local` y `tests/architecture` (`npx vitest run tests/core tests/local tests/architecture --maxWorkers=4`), `npm run build` y `git diff --check` en verde.
- **Próximos pasos (pendientes):**
  1. **Pagos por internet con comprobantes preaprobados (pendiente — retomar más adelante):** diseño preliminar documentado en [`adr-001-pagos-preaprobados.md`](./nucleo-conversacional/adr-001-pagos-preaprobados.md). **No implementar código** hasta cerrar la consulta de campo con negocios reales sobre cuentas/comisiones y coordinar el contrato compartido de adjuntos de imagen.
  2. Validar manualmente en el runtime integrado `outside-hours`, sugerencias locales, desambiguación horaria (`9:00`, `a las 4`) y un negocio configurado en otro rubro (p. ej. odontología o uñas).
  3. En Fase 6 de Intermediario, coordinar la captura/validación opcional de `customerPhone` cuando un contacto BSUID no traiga teléfono (manteniendo `contactId` intacto).

---

## 1. Fronteras de propiedad y reglas obligatorias

- **Propiedad exclusiva:** `packages/core/src/`, `tests/core/`, `docs/PLAN_nucelo-conversacional.md`, `docs/nucleo-conversacional/`.
- **Prohibido modificar:** `apps/local/`, `apps/intermediario/`, `tests/local/`, `tests/intermediario/`, `docs/PLAN_TRABAJO_SERESTA_*.md`.
- **Zona compartida (coordinar antes de cambiar contratos):** `packages/core/src/types.ts`, `packages/core/src/config/load-config.ts`, `packages/core/src/messaging/whatsapp-connector.ts`, `package.json`, `AGENTS.md`, `README.md`.
- **Candado automático:** `tests/architecture/module-boundaries.test.ts` falla `npm test` si `packages/core/src/` importa `better-sqlite3`, `electron`, `whatsapp-web.js`, `googleapis`, `qrcode`, `qrcode-terminal`, `preact`, `notyf`, `sweetalert2`, `driver.js`, `cloudflare:*`, `apps/local/` o `apps/intermediario/`.
- **Prevenciones operativas:**
  - Revisar `git status --short` antes de editar; no revertir ni reformatear trabajo ajeno.
  - TypeScript estricto, ESM con extensión `.js`, cero `any`, cero fallos silenciosos y cero IA generativa en `packages/core/src/`.
  - Nunca conectar WhatsApp ni Google Calendar reales en pruebas automáticas.
  - Si `tests/core/conversation/coordinator.test.ts` da timeout intermitente en suite completa, validar con `npx vitest run --maxWorkers=4`.
  - **Meta BSUID:** la identidad dual opcional (teléfono/BSUID) y `@meta.bsuid.pinger` pertenecen a `apps/intermediario/`; el núcleo ya es agnóstico a `contactId` (`@lid`, teléfono o BSUID) y trata `customerPhone` como opcional.
  - Mantener [`docs/nucleo-conversacional/guia-tecnica.md`](./nucleo-conversacional/guia-tecnica.md) alineada si cambian contratos o responsabilidades.

---

## 2. Arquitectura y flujo de un turno

```text
mensaje entrante
  -> packages/core/src/messaging (cola, deduplicación, FIFO por contacto)
  -> ConversationCoordinator.handleMessage
      -> analyzeReservationMessage
          -> analyzeMessage (corrección ortográfica única -> intención + política -> entidades)
          -> resolución de servicio contra catálogo canónico
      -> enrutado según estado e intención (booking / disponibilidad / cancelación / catálogo / cortesía / entrada)
      -> validateScheduleWithCalendar y puertos de reserva/calendario cuando aplica
      -> persistencia de conversación
  -> entrega de respuesta por el conector externo
```

- **`nlp/`:** interpreta lenguaje (normaliza, detecta intenciones, extrae entidades y compara servicios). No conduce diálogo ni valida agenda.
- **`booking/`:** resuelve servicio canónico, políticas de barbero, fecha, horario, bloques, disponibilidad y resumen. No conoce mensajes ni conectores.
- **`conversation/`:** conduce el diálogo, mantiene borrador/estado, decide preguntas y arma respuestas. Delega persistencia y calendario a puertos.
- **`reservations/`:** contratos de reservas/calendario, adaptadores en memoria y política de retención.
- **`messaging/`:** cola durable, FIFO por contacto, deduplicación, reintentos y contrato neutral `WhatsAppConnector`.
- **`config/`:** perfiles multi-rubro (`business-profiles.ts`) y carga/validación estricta de `ConfiguracionNegocio` (`load-config.ts`).
- **`time/`:** única fuente de verdad de fecha calendario, zona horaria y combinación fecha/hora (`business-time.ts`).
- **`types.ts`:** vocabulario y contratos compartidos.

**2 conexiones internas que no se deben romper:**
1. `booking/reservation-intake.ts` y `nlp/message-analysis.ts` validan la configuración mediante `assertValidatedBusinessConfig` (`config/load-config.ts`); no duplicar esa validación en otros flujos.
2. `availability-inquiry-flow.ts` reutiliza `validateScheduleWithCalendar` de `booking-flow.ts`; conservar un único punto de validación y las pruebas de ambos flujos.

---

## 3. Invariantes y reglas de dominio

- **Enrutado y persistencia:** `ConversationCoordinator.handleMessage` usa `receivedAt` (o reloj inyectable), deduplica por ID externo en historial (falla si el ID existe sin respuesta guardada), pide aclaración ante acciones incompatibles y persiste la conversación al final del turno (los flujos no persisten por su cuenta).
- **Reserva y estados canónicos (`types.ts`):** orden `barberId → serviceId → requestedDate → requestedTime → customerName`. Estados activos: `collecting-barber`, `collecting-service`, `collecting-date`, `collecting-time`, `collecting-customer-data`, `awaiting-confirmation`, `awaiting-final-confirmation`. Cierre posterior: `awaiting-acknowledgment` (60 s). TTL de conversación: 10 min (`CONVERSATION_TTL_MINUTES`). Estados `completed`, `cancelled` y `expired` no se retoman. Doble confirmación obligatoria; `pending` → evento externo → `confirmed` (nunca confirmar antes). Cancelar borrador limpia datos y no toca citas confirmadas; `confirmed` nunca se purga.
- **Otros flujos:** consulta independiente (`availability-inquiry-flow.ts`) nunca crea reserva; cancelación (`cancellation-flow.ts`) elimina primero en Calendar usando el calendario del barbero (incluso archivado, con fallback legado) y luego marca `cancelled`; consulta de catálogo durante reserva conserva el borrador salvo cambio explícito de barbero.
- **NLP, negaciones y menús:** `detection.score` cuenta evidencia, **no es una probabilidad**. Las negaciones impiden activar reglas positivas. «Sí/no» aislados dependen del estado y la pregunta esperada (nunca buscar palabras en respuestas anteriores). Menú `1`/`2`/`3` solo aplica en estado inactivo tras mostrar menú; listas numeradas usan `offeredOptions`. `ConfiguracionNegocio.services` es la única fuente de verdad (`service-resolution.ts` no elige ante ambigüedad). Nombre sin prefijo solo se acepta cuando toca `customerName`.
- **Fechas, horas y agenda:** `requestedDate` es fecha calendario a medianoche UTC (`formatCalendarDate`); el inicio de cita es un instante creado solo con `combineDateAndTime(dateOnly, time, business.timezone)`. `endsAt` (fin real) ≠ `occupiedEndsAt` (fin de bloques). Rechazar inicios desalineados (no redondear). `ambiguousTime` se resuelve localmente (`resolveContextualAmbiguousTime`) solo si una de las dos interpretaciones cae en tramo abierto; si no, pregunta mañana/noche (7–11) o mañana/tarde. `outside-hours` distingue overrun dentro de tramo abierto vs. hora cerrada y sugiere hasta 3 bloques locales sin consultar Calendar. Nunca confirmar disponibilidad sin `existingAppointments` reales.
- **Multi-barbero y multi-rubro (`barber-policy.ts`, `business-profiles.ts`):** `ConfiguracionNegocio` soporta `businessType` (`tipoNegocio`, default `'barberia'`) y `staffLabel` (`etiquetaProfesional`) opcionales; `load-config.ts` acepta `profesionales` y `equipo` como alias retrocompatibles de `barberos`, conservando internamente `barberId`, `collecting-barber` y `BarberConfig`. `ConfiguracionNegocio.barbers` soporta `serviceIds`, `businessHours` (`horariosAtencion`) y `closures` (`cierres`) opcionales; hereda del negocio si faltan y los cierres generales siempre aplican. Un profesional sin `googleCalendarId` no es operativo. Reservas de profesionales distintos pueden coincidir en hora; reservas heredadas sin `barberId` bloquean de forma conservadora. IDs de reserva deterministas por conversación y profesional. Sin reprogramación.

---

## 4. Contratos (puertos y adaptadores)

- `ConversationStore` (`conversation/store.ts`): `get` y `getByContact` devuelven `null` si no existe; `deleteExpired` devuelve cantidad.
- `ReservationRepository` (`reservations/reservation-repository.ts`): `createPendingIfAvailable` atómico e idempotente (incluye `barberId` en equivalencia de contenido).
- `ReservationCalendar` (`reservations/reservation-calendar.ts`): ocupados, creación y eliminación de evento (sin SDK en `packages/core/`).
- `IncomingMessageStore` / `IncomingMessageProcessor` (`messaging/`): FIFO por contacto, deduplicación, reintentos acotados y cuarentena `failed`.
- `WhatsAppConnector` (`messaging/whatsapp-connector.ts`): interfaz neutral implementada por `apps/local/` y adaptadores externos.
- **Adaptadores concretos:** memoria en `packages/core/src/` (solo pruebas/consola); SQLite en `apps/local/src/storage/`; D1 en `apps/intermediario/src/`.

---

## 5. Índice completo de archivos — `packages/core/src/`

### Conversación (`packages/core/src/conversation/` — 17 archivos)

| Archivo | Responsabilidad |
|---|---|
| `coordinator.ts` | Carga/crea conversación, analiza una vez, enruta y persiste el turno. |
| `booking-flow.ts` | Reserva, recopilación, horarios, cambios, doble confirmación y cancelación de borrador. |
| `availability-inquiry-flow.ts` | Consulta independiente; nunca crea una reserva. |
| `cancellation-flow.ts` | Selección y cancelación explícita de cita confirmada. |
| `reservation-progress.ts` | Campos pendientes, siguiente pregunta y fusión/invalidez de derivados. |
| `reservation-schedule.ts` | Tipos y validación de servicio/fecha/hora para el diálogo. |
| `booking-changes.ts` | Detecta cambios solicitados y resuelve hora aclarada/contextual. |
| `offered-options.ts` | Guarda y valida selecciones numeradas de barbero/servicio/hora. |
| `barber-selection.ts` | Reconoce nombres de profesionales y solicitudes de cambio multi-rubro. |
| `booking-replies.ts` | Prompts, resumen, sugerencias locales y motivos de rechazo adaptados al rubro. |
| `catalog-reply.ts` | Lista de servicios/precios activos. |
| `entry-replies.ts` | Bienvenida, menú, selección de entrada y aclaración de acciones. |
| `courtesy-flow.ts` | Saludos, agradecimientos y despedidas fuera de reserva activa. |
| `post-confirmation-flow.ts` | Acuse/cierre posterior a cita confirmada. |
| `turn-utils.ts` | Historial de mensajes, contexto corto y tipo `FlowReply`. |
| `store.ts` | Contrato `ConversationStore`. |
| `memory-store.ts` | Adaptador en memoria para pruebas/consola. |

### NLP (`packages/core/src/nlp/` — 14 archivos)

| Archivo | Responsabilidad |
|---|---|
| `message-analysis.ts` | Unifica corrección ortográfica, detección y extracción con catálogo compartido. |
| `intent-detector.ts` | Evidencia de intención, negaciones, marcos y contexto corto. |
| `intent-policy.ts` | Decide aceptar, aclarar acciones incompatibles u ofrecer opciones. |
| `intent-frames.ts` | Patrones verbo + servicio, de catálogo o genéricos. |
| `synonyms.ts` | Vocabulario y negaciones por intención (sin hardcodear servicios). |
| `normalize.ts` | Normalización de intención/extracción y separación de emojis. |
| `spelling-corrector.ts` | Correcciones seguras por palabra completa (positivos + negativos). |
| `entity-extractor.ts` | Servicio, fecha, hora, franja, hora ambigua y nombre. |
| `date-parser.ts` | Fechas calendario, relativas, días y recurrencias. |
| `service-catalog.ts` | Deriva catálogo NLP de servicios activos y alias. |
| `service-matcher.ts` | Comparación específica/ambigua con nombres, alias y equivalencias. |
| `service-term-equivalences.ts` | Equivalencias léxicas; no crea catálogo. |
| `service-presets.ts` | Plantillas/sugerencias de alias; no sustituyen el catálogo real. |
| `intent-console.ts` | Consola interactiva (`npm run intent:console`). |

### Agenda, configuración, tiempo, reservas, mensajería y tipos

- **`booking/` (9):** `reservation-intake.ts`, `barber-policy.ts`, `service-resolution.ts`, `service-validator.ts`, `booking-date-policy.ts`, `business-hours-validator.ts`, `appointment-schedule.ts`, `appointment-availability.ts`, `reservation-summary.ts`.
- **`config/` (2):** `business-profiles.ts`, `load-config.ts`.
- **`time/` (1):** `business-time.ts`.
- **`reservations/` (5):** `reservation-calendar.ts`, `reservation-repository.ts`, `reservation-retention.ts`, `memory-reservation-calendar.ts`, `memory-reservation-repository.ts`.
- **`messaging/` (5):** `incoming-message-policy.ts`, `incoming-message-processor.ts`, `incoming-message-store.ts`, `whatsapp-connector.ts`, `whatsapp-contact.ts`.
- **Raíz (1):** `types.ts`.

---

## 6. Pruebas, comandos y procedimiento de cambio

- **Pruebas:** `tests/core/{nlp,booking,conversation,time,config,messaging,reservations}/` y `tests/architecture/module-boundaries.test.ts`.
- **Comandos desde la raíz:**
  ```powershell
  npx vitest run tests/core/nlp tests/core/booking tests/core/time
  npx vitest run tests/core/conversation
  npx vitest run --maxWorkers=4
  npm run build
  git diff --check
  ```
- **Checklist para modificar el núcleo:**
  1. Ubicar la capa exacta (NLP, agenda, flujo, puerto o contrato).
  2. Reutilizar helpers existentes antes de crear lógica nueva.
  3. Agregar pruebas positivas, negativas/ambiguas y de estado usando reloj y puertos falsos.
  4. Ejecutar pruebas enfocadas, luego suite completa (`--maxWorkers=4`), `npm run build` y `git diff --check`.
  5. Actualizar esta guía si cambian rutas, responsabilidades, estados o reglas observables.
