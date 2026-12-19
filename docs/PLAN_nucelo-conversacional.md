# Guía técnica del núcleo conversacional

Referencia para orientar cambios en el núcleo conversacional existente. Describe
responsabilidades, flujo, contratos, invariantes y pruebas para que un agente
pueda trabajar en el área correcta sin duplicar reglas ni acoplarla a un
conector.

Esta guía no reemplaza el código ni sus pruebas: ante una discrepancia, verificar
el comportamiento implementado y actualizar esta guía si el cambio lo modifica.
Se limita a `src/core/`; no describe los planes ni la composición de productos
Local o Intermediario.

## Estado actualizado — 14/12/2026

- Se completó el **análisis, comparación y diseño preliminar de pagos por
  internet con pre-aprobación de comprobantes (Prioridad 2)** y quedó
  documentado en
  [`docs/nucleo-conversacional/adr-001-pagos-preaprobados.md`](./nucleo-conversacional/adr-001-pagos-preaprobados.md):
  - **Enfoque acordado:** Seresta no maneja dinero ni pasarelas; aplica un
    pipeline híbrido de **filtro local \$0** (solo en estado esperado + hash
    `SHA-256`) → **extracción JSON con IA multimodal económica** en
    `src/connectors/` (~$450–$1.500 COP por 1.000 comprobantes, sin decidir
    aprobación) → **pre-validación 100 % determinística en `src/core/`**
    (monto, destinatario con soporte de máscaras `***4567`, fecha reciente y
    unicidad de referencia) → **aprobación final humana** del propietario/barbero.
  - **Protección de agenda y ahorro de cuotas (Calendar y Meta):** bloqueo en
    **2 fases** (Fase 1 solo en `SQLite`/`D1` esperando captura = **0 llamadas
    a Calendar**; Fase 2 evento `⏳ [POR VERIFICAR PAGO]` en Calendar tras
    pre-aprobación para evitar cruces presenciales) y confirmación del dueño
    desde bandeja en **Electron** (Local) o panel web ligero (Intermediario,
    evitando plantillas pagas de Meta y respondiendo al cliente dentro de la
    ventana gratuita de 24 h).
  - **Configuración prevista:** política `desactivado` | `opcional` (inicial) |
    `obligatorio` y cuentas receptoras a nivel negocio con herencia/override
    opcional por barbero. **No implementar código** hasta cerrar la consulta de
    campo con barberías reales sobre cuentas/comisiones y coordinar contratos
    compartidos de adjuntos de imagen.
- Se mantienen implementadas y validadas las **mejoras de horario, ahorro de
  cuota de Calendar y desambiguación horaria (Prioridad 1 completa, 09/12/2026)**:
  - **Distinción precisa en `outside-hours` (`business-hours-validator.ts` y `booking-replies.ts`):**
    `findOverrunScheduleSegment` separa cuándo la hora de inicio sí cae dentro
    de un tramo abierto pero el servicio excede el cierre (p. ej. «A las
    11:45 a. m., el servicio de 30 minutos no cabe porque terminaría después del
    cierre (12:00)…») frente a cuándo el local está cerrado a esa hora («Las
    8:00 a. m. están fuera del horario de atención.» / «La 1:00 p. m. está
    fuera del horario de atención.»), sin culpar a la duración del servicio.
  - **Ejemplos horarios locales sin consultas extra a Google Calendar (`booking-replies.ts`):**
    se eliminó el `Ej.: 3 pm o 15:00` estático que contradecía horarios
    matutinos y la pregunta duplicada en rechazos. Ahora `outside-hours`,
    `misaligned-start` y `past-time` sugieren hasta **3 bloques válidos cercanos**
    calculados localmente sobre el horario del barbero/día (**0 llamadas extra
    a Google Calendar**), presentándolos explícitamente *«para comprobar
    disponibilidad»* (sin prometer cupos no verificados).
  - **Opción A para horas sin `am/pm` (`business-hours-validator.ts`, `booking-changes.ts`, `booking-flow.ts`, `availability-inquiry-flow.ts`, `booking-replies.ts`):**
    `disambiguateTimeByBusinessHours` y `resolveContextualAmbiguousTime`
    resuelven automáticamente en local (**0 llamadas extra a Calendar**) una
    hora como `9:00` o `a las 4` cuando ya se conocen barbero y fecha y **solo
    una** de sus dos interpretaciones (`09:00` vs. `21:00`) cae dentro de un
    tramo abierto de ese día. Si ambas o ninguna aplican (o aún falta
    fecha/barbero), se conserva `ambiguousTime` y se pregunta, usando «¿de la
    mañana o de la noche?» para horas `7–11`.
  - **Regresiones:** añadidas en `tests/core/booking/business-hours-validator.test.ts`,
    `tests/core/conversation/booking-replies.test.ts`,
    `tests/core/conversation/coordinator-barber.test.ts` y
    `tests/core/conversation/coordinator-ambiguous-time.test.ts`.
- Validación actual: **63/63 archivos, 968/968 pruebas pasan**
  (`npx vitest run --maxWorkers=4`), `npm run build` y `git diff --check`
  pasan. No se conectaron WhatsApp ni Google Calendar reales.
- Se mantiene cerrada la **auditoría end-to-end de multi-barbero (`barberId`)**
  (06–07/12/2026): unificación de `cancellation-flow.ts` con `barber-policy.ts`,
  selección/cambio de barbero por nombre sin falsos `customerName` ni «dato no
  reconocido», sincronización de `offeredOptions` en catálogo y aislamiento
  entre barberos con bloqueo conservador de citas legadas.
- **Próximos pasos del núcleo conversacional:**
  1. Validar manualmente en el runtime integrado las mejoras recientes de
     `outside-hours`, sugerencias locales y desambiguación de `9:00` / horas sin
     `a. m.`/`p. m.`.
  2. Tras la consulta con barberías reales sobre cuentas/comisiones, coordinar
     el contrato compartido de imágenes y abrir el plan de implementación de
     [`adr-001-pagos-preaprobados.md`](./nucleo-conversacional/adr-001-pagos-preaprobados.md).

### Prevenciones de coordinación

- Árbol de trabajo compartido sin commits intermedios: revisar
  `git status --short` antes de editar y no modificar ni revertir archivos de
  `src/desktop/`, `src/runtime/`, `spikes/` ni los otros
  `PLAN_TRABAJO_SERESTA_*.md`.
- Si `tests/core/conversation/coordinator.test.ts` presenta un timeout
  intermitente al ejecutar la suite completa, validar con
  `npx vitest run --maxWorkers=4` o aislando el archivo antes de asumir una
  regresión.
- Mantener `docs/nucleo-conversacional/guia-tecnica.md` alineada si cambian
  contratos o responsabilidades.
- Las fronteras de propiedad por agente están definidas en `AGENTS.md` y se
  verifican automáticamente dentro de `npm test` mediante
  `tests/architecture/module-boundaries.test.ts`.
- **Meta BSUID (18/12/2026):** la capa de identidad dual opcional
  (teléfono/BSUID, `customer_identities` y respuesta a `@meta.bsuid.pinger`)
  pertenece al agente de **Seresta Intermediario**
  (`spikes/cloudflare-viability/`). El núcleo ya es agnóstico a `contactId`;
  solo coordinará en Fase 6 la captura/validación opcional de `customerPhone`
  cuando falte, manteniendo `contactId` intacto.

## 1. Mapa rápido

```text
mensaje entrante
  -> core/messaging (cola, deduplicación, orden por contacto y entrega)
  -> ConversationCoordinator.handleMessage
      -> analyzeReservationMessage
          -> analyzeMessage
              -> corrección ortográfica
              -> detección de intención + política de decisión
              -> extracción de entidades con catálogo del negocio
          -> resolución de servicio contra el catálogo canónico
      -> enrutado según estado e intención
          -> booking / consulta de disponibilidad / cancelación /
             catálogo / cortesía / entrada
      -> validación de agenda y puertos de reserva/calendario cuando aplica
      -> persistencia de conversación
  -> core/messaging entrega la respuesta
```

La composición actual del runtime local está en
[`src/runtime/local-runtime.ts`](../../src/runtime/local-runtime.ts). El
coordinador depende de contratos y recibe los repositorios/calendario por
opciones; no añadas WhatsApp, Google Calendar ni Electron a los flujos.

## 2. Límites de responsabilidad

- **`core/nlp/` interpreta lenguaje:** normaliza, detecta intenciones, extrae
  entidades y compara servicios contra un catálogo recibido. No decide el
  siguiente paso conversacional, no valida disponibilidad y no crea reservas.
- **`core/booking/` resuelve y valida datos de reserva:** servicio canónico,
  fecha, horario, duración, bloques y resumen. No conoce mensajes ni conectores.
- **`core/conversation/` conduce el diálogo:** mantiene estado y datos parciales,
  escoge un flujo, decide qué preguntar y forma la respuesta. Delega la
  disponibilidad y persistencia a sus contratos.
- **`core/reservations/` define contratos y adaptadores de agenda/reservas.**
  El calendario es un puerto; los adaptadores concretos pertenecen a la capa de
  composición/conectores.
- **`core/messaging/` recibe y entrega mensajes:** cola persistente, FIFO por
  contacto, deduplicación, recuperación y envío. No dupliques estas funciones
  dentro del coordinador.
- **`core/types.ts` es el vocabulario compartido:** contratos de negocio,
  conversación, reserva, servicio, entidades y estados.

Hay dos conexiones internas que conviene conocer antes de reorganizar módulos:

1. `booking/reservation-intake.ts` valida la configuración mediante
   `assertValidatedBusinessConfig` de `src/config/load-config.ts`; no repliques
   esa validación en el detector ni en cada flujo.
2. `availability-inquiry-flow.ts` reutiliza
   `validateScheduleWithCalendar` de `booking-flow.ts`. Si se mueve esa
   operación, conserva un único punto de validación y sus pruebas de ambos
   flujos.

## 3. Entrada y enrutado de un turno

`ConversationCoordinator.handleMessage` es el punto de entrada de la
conversación:

1. Usa `receivedAt` si viene del transporte; si no, usa el reloj inyectable.
   Busca la conversación por negocio/contacto, respetando vencimiento y estados
   terminales.
2. Si el ID externo ya aparece en el historial, devuelve la respuesta
   persistida en vez de volver a ejecutar el turno. Si el mensaje aparece sin
   respuesta guardada, falla explícitamente.
3. Analiza el texto con el contexto corto que corresponda al estado actual. La
   detección expone intención principal, intenciones secundarias, negaciones,
   evidencia y decisión; `score` cuenta coincidencias, **no es una
   probabilidad**.
4. Si hay acciones incompatibles (por ejemplo, reservar y cancelar), pide una
   aclaración en vez de elegir. Luego encola la respuesta en el historial y
   persiste la conversación.
5. Enruta, en términos generales, cancelación de cita confirmada, consulta de
   disponibilidad, acuse posterior a la confirmación, consulta de catálogo,
   cortesía, menú/entrada o reserva activa/nueva.
6. Persiste la conversación después de que el flujo termina. Un flujo no debe
   abrir otra conversación store ni persistir por su cuenta.

Al consultar catálogo durante una reserva, el coordinador conserva los datos y
el estado del borrador y añade el siguiente paso pendiente a la respuesta,
excepto cuando el cliente pide explícitamente cambiar de barbero: en ese caso
actualiza la selección y descarta datos derivados o servicios incompatibles.
La consulta independiente de disponibilidad tampoco crea una reserva: indica
cómo iniciar una con `agendar`, y el flujo de reserva comienza solo cuando el
cliente lo pide.

## 4. Flujos y estados conversacionales

Los tipos canónicos están en `src/core/types.ts`. Los nombres de estado son
parte del contrato con el almacenamiento y los enrutadores; no añadas cadenas de
estado dispersas ni cambies una transición sin cubrir su entrada, continuación
y terminación.

### Reserva

`booking-flow.ts` recoge los campos en este orden:
`barberId` → `serviceId` → `requestedDate` → `requestedTime` → `customerName`.
`reservation-progress.ts` es la fuente de verdad para campos pendientes y para
fusionar datos: al cambiar barbero/servicio/fecha/hora se invalidan los valores
derivados que ya no son válidos.

- Estados activos: `collecting-barber`, `collecting-service`, `collecting-date`,
  `collecting-time`, `collecting-customer-data`, `awaiting-confirmation` y
  `awaiting-final-confirmation`.
- Si hay varios barberos activos y con calendario, se pide una selección por
  nombre u opción numerada; no se asigna uno arbitrariamente. Con un solo
  barbero operativo se selecciona automáticamente. La opción numérica solo es
  válida si corresponde al último menú ofrecido.
- El cambio explícito de barbero conserva los datos compatibles, descarta
  instantes derivados y vuelve a comprobar la agenda. Si el servicio no está
  permitido para el nuevo barbero, se elimina y se pregunta por uno válido.
- Una hora sin `a. m.`/`p. m.` (por ejemplo, «9:00» o «a las 4») es extraída en
  NLP como `ambiguousTime` (sin adivinar el periodo). Cuando el flujo ya conoce
  el barbero y la fecha, `resolveContextualAmbiguousTime` comprueba localmente
  sus tramos de atención: si exactamente una de las dos interpretaciones cae en
  un tramo abierto, la adopta como `requestedTime`; si ambas o ninguna aplican
  (o falta fecha/barbero), conserva `ambiguousTime` y pregunta el periodo («de
  la mañana o de la noche» para horas 7–11; «de la mañana o de la tarde» para el
  resto).
- La primera respuesta afirmativa al resumen valida de nuevo la agenda y
  solicita una segunda confirmación detallada. Solo la afirmación explícita de
  `awaiting-final-confirmation` intenta crear la cita.
- La creación revalida el hueco, reclama una reserva `pending` de manera
  atómica, crea el evento externo y después la actualiza a `confirmed`. No
  presentes una cita como confirmada antes de que las operaciones necesarias
  concluyan.
- Cancelar un borrador limpia sus datos y no toca citas confirmadas. La
  cancelación de una cita confirmada es otro flujo.

### Consulta independiente de disponibilidad

`availability-inquiry-flow.ts` pide el servicio y la fecha que falten. Con una
hora concreta valida ese horario; sin hora presenta horarios libres calculados
con la duración del servicio, horario del negocio, reservas locales y agenda
externa. La respuesta aclara que todavía no existe una cita. Puede conservar
datos al revisar otra fecha, pero no crea ni reclama una reserva.

### Cancelar cita confirmada

`cancellation-flow.ts` localiza las próximas citas confirmadas del contacto,
pide elegir una si hay varias y exige confirmación explícita. Al confirmar,
elimina primero el evento del calendario y luego marca la reserva local como
`cancelled`. No borra el historial en ese turno; la retención se gestiona desde
`reservations/reservation-retention.ts`.

### Otros turnos

- `catalog-reply.ts`: lista servicios/precios activos; aclara ambigüedad y no
  inventa entradas. El coordinador decide cómo retomar un flujo interrumpido.
- `courtesy-flow.ts` y `post-confirmation-flow.ts`: cortesías antes/durante
  estados no activos y cierre tras confirmar, respectivamente.
- `entry-replies.ts`: bienvenida, menú, selección de menú y aclaración de
  intención incompatible.

## 5. Interpretación de mensajes y datos

`booking/reservation-intake.ts` reúne el análisis y traduce solo entidades
reconocidas a `ReservationData`. `nlp/message-analysis.ts` aplica una corrección
ortográfica una vez y comparte el texto corregido entre detector y extractor;
usa el catálogo operativo derivado de servicios activos del negocio.

- **Intención y entidades son señales distintas.** La intención determina qué
  quiere hacer el cliente; el extractor solo aporta datos reconocidos. No
  conviertas la mención de una fecha/servicio en una intención de reservar ni
  completes campos por contexto implícito.
- **Negaciones y conflictos:** las reglas negadas no deben activar su acción.
  Intenciones informativas compatibles pueden coexistir; acciones de reserva
  incompatibles deben aclararse mediante `intent-policy.ts`.
- **Respuestas cortas:** el detector admite contexto específico; el coordinador
  lo aporta cuando el estado espera confirmación/rechazo. No clasifiques un «sí»
  buscando palabras dentro de cualquier respuesta anterior. La selección de
  opciones numeradas se valida aparte.
- **Menús numerados:** la selección `1`/`2`/`3` del menú solo aplica en estado
  inactivo y si el último mensaje saliente contiene la instrucción del menú.
  Barberos, servicios y horarios usan `offeredOptions`; además de corresponder
  al tipo de paso actual, el último mensaje debe contener la instrucción de
  selección. No interpretes números aislados como opción fuera de ese contexto.
- **Servicios:** `ConfiguracionNegocio.services` es el catálogo canónico. NLP
  puede usar alias, equivalencias y sugerencias de `service-presets.ts`, pero no
  crea servicios de negocio. Solo `service-resolution.ts` traduce una
  coincidencia a un `serviceId` válido; si es ambigua, el flujo pregunta y no
  elige.
- **Nombre:** el nombre con prefijo explícito se extrae en NLP. Un nombre sin
  prefijo se acepta en `booking-flow.ts` únicamente cuando el siguiente campo
  esperado es `customerName`. No deduzcas un nombre de otros datos o de un
  número de contacto.
- **Fechas y horas:** `requestedDate` es una fecha calendario representada a
  medianoche UTC; un `Date` de inicio es un instante. Usa
  `time/business-time.ts`; combina día y hora exclusivamente con
  `combineDateAndTime(dateOnly, time, business.timezone)`. Para mostrar una
  fecha calendario usa `formatCalendarDate`; para instantes, formatea en la
  zona horaria del negocio. Nunca cambies silenciosamente la fecha ni redondees
  una hora no alineada.
- **Modelos:** `ReservationData` es un borrador parcial; `Reservation` es una
  cita persistida. No trates `pending` como confirmada. `startsAt`, `endsAt` y
  `occupiedEndsAt` en el borrador son valores derivados y deben invalidarse si
  cambian sus entradas.

### Contrato multi-barbero

`ConfiguracionNegocio.barbers` contiene `BarberConfig`. El núcleo usa `id`,
`name`, `active` y `googleCalendarId`; `serviceIds` y `businessHours` son
opcionales y se heredan del negocio cuando faltan. `barber-policy.ts` proyecta
el calendario y horario del barbero y filtra sus servicios. Los cierres
generales permanecen aplicables.

La selección se guarda en `ReservationData.barberId` y se propaga a
`Reservation.barberId`. El payload SQLite ya persiste el objeto completo, por
lo que no hace falta una columna específica. Los IDs de reserva son
deterministas por conversación y barbero para permitir cambiar de barbero sin
reutilizar una reserva provisional de otro calendario.

La selección se implementa en `conversation/barber-selection.ts`; el
coordinador y los flujos de reserva/disponibilidad la conectan con la política.
La cancelación usa el calendario configurado de la cita, incluso si el barbero
está archivado. No se implementa reprogramación.

La configuración local actual aún requiere que el agente Local cree y asigne
un calendario distinto por barbero. `getAvailableBarbers` no considera
operativo a un barbero sin `googleCalendarId`. `src/config/load-config.ts` ya
incorpora `serviceIds`, `businessHours` (`horariosAtencion`) y `closures`
(`cierres`) opcionales por barbero; cuando faltan, se heredan los valores
generales.

## 6. Validación de agenda y contratos

`reservation-schedule.ts` traduce la entrada a un resultado
`incomplete`/`invalid`/`valid`. `booking/` aplica políticas; la consulta a
disponibilidad real se coordina en `validateScheduleWithCalendar`:

- Combina eventos ocupados del calendario con reservas locales. Excluye la
  reserva propia cuando corresponde a un reintento.
- Consulta el calendario del barbero elegido y filtra reservas locales por
  `barberId`. Repositorios permiten solapamientos entre barberos distintos;
  reservas heredadas sin `barberId` bloquean de forma conservadora.
- No confirmes disponibilidad solo con horario laboral local: para detectar
  solapamientos se necesita `existingAppointments` proveniente de una fuente
  real. Los adaptadores de pruebas en memoria no representan disponibilidad
  real.
- `endsAt` representa el final real del servicio; `occupiedEndsAt` representa
  el límite del bloque de agenda. No los confundas.
- Un inicio debe alinearse con el intervalo configurado desde la apertura del
  tramo. Si no está alineado, se rechaza; no se redondea.

Contratos cercanos:

- `ConversationStore` (`conversation/store.ts`): lectura por ID/contacto,
  escritura y borrado por expiración. Devuelve `null` cuando no existe; la
  limpieza devuelve una cantidad.
- `ReservationRepository` (`reservations/reservation-repository.ts`): reserva
  provisional sin solapamientos del mismo barbero, lectura, búsqueda de citas
  que bloquean y actualización. `createPendingIfAvailable` debe conservar
  atomicidad e idempotencia, incluyendo `barberId` en la equivalencia del
  contenido.
- `ReservationCalendar` (`reservations/reservation-calendar.ts`): consulta de
  ocupados, creación y eliminación de evento. No importes su SDK en el flujo.
- `MemoryConversationStore`/`MemoryReservationRepository` son útiles para
  pruebas; `SqliteConversationStore`/`SqliteReservationRepository` son
  adaptadores. Mantén el mismo contrato observable en ambos.

## 7. Conversación, persistencia y retención

- `CONVERSATION_TTL_MINUTES` es 10 minutos sin respuesta; un mensaje ordinario
  renueva el vencimiento. El estado `awaiting-acknowledgment` usa un plazo
  separado de 60 segundos para el cierre posterior a la confirmación.
- Los estados `completed`, `cancelled` y `expired` no se retoman como
  conversación activa. La expiración de una conversación no debe eliminar una
  reserva confirmada: las citas se consultan desde `ReservationRepository`.
- No purgues citas `confirmed`. Las reservas `pending` abandonadas y las
  canceladas tienen políticas separadas en `reservation-retention.ts`.
- El procesador de mensajes serializa por contacto y persiste la respuesta
  antes de entregarla. La entrega puede reintentarse; conserva el ID externo y
  la respuesta persistida para no volver a ejecutar una operación de negocio
  ante duplicados.

## 8. Índice de archivos

### Conversación — `src/core/conversation/`

| Archivo | Responsabilidad |
|---|---|
| `coordinator.ts` | Carga/crea estado de conversación, analiza una vez, enruta y persiste el turno. |
| `booking-flow.ts` | Reserva, recopilación, horarios, cambios, doble confirmación y cancelación del borrador. |
| `availability-inquiry-flow.ts` | Consulta independiente; no crea una reserva. |
| `cancellation-flow.ts` | Selección y cancelación explícita de una cita ya confirmada. |
| `reservation-progress.ts` | Campos requeridos, siguiente pregunta y fusión/invalidez de datos derivados. |
| `reservation-schedule.ts` | Tipos y validación de servicio/fecha/hora para la conversación. |
| `booking-changes.ts` | Detecta campos que se quieren cambiar, aplica cambios y resuelve hora aclarada. |
| `offered-options.ts` | Guarda y valida selecciones numeradas de barbero/servicio/hora. |
| `barber-selection.ts` | Reconoce nombres de barberos y solicitudes explícitas de cambio. |
| `booking-replies.ts` | Prompts, resumen, horarios disponibles y motivos de rechazo. |
| `catalog-reply.ts` | Respuestas de lista de servicios/precios. |
| `entry-replies.ts` | Bienvenida, menú, selección de entrada y aclaración de acciones. |
| `courtesy-flow.ts` | Saludos, agradecimientos y despedidas fuera de una reserva activa. |
| `post-confirmation-flow.ts` | Acuse/cierre posterior a una cita confirmada. |
| `turn-utils.ts` | Historial de mensajes, pregunta saliente/contexto corto y tipo de respuesta común. |
| `store.ts` | Contrato de persistencia de conversación. |
| `memory-store.ts` | Adaptador en memoria. |
| `sqlite-store.ts` | Adaptador SQLite y serialización/deserialización de fechas. |

### NLP — `src/core/nlp/`

| Archivo | Responsabilidad |
|---|---|
| `message-analysis.ts` | Unifica corrección, detección y extracción; pasa un catálogo compartido. |
| `intent-detector.ts` | Ordena evidencia de intención, reglas negadas, marcos y contexto corto. |
| `intent-policy.ts` | Decide aceptar, aclarar acciones incompatibles u ofrecer opciones. |
| `intent-frames.ts` | Patrones verbo + servicio, de catálogo o genéricos; no resuelve el servicio. |
| `synonyms.ts` | Vocabulario y negaciones por intención; revisar el nombre de regla existente antes de añadir otro. |
| `normalize.ts` | Normalización de intención/extracción y separación de emojis. |
| `spelling-corrector.ts` | Correcciones seguras por palabra completa; cada regla requiere positivos y negativos. |
| `entity-extractor.ts` | Servicio, fecha, hora, franja, hora ambigua y nombre. |
| `date-parser.ts` | Clasifica/resuelve fechas calendario, relativas, días y recurrencias. |
| `service-catalog.ts` | Deriva catálogo NLP de servicios activos y alias. |
| `service-matcher.ts` | Comparación específica/ambigua con nombres, alias y equivalencias. |
| `service-term-equivalences.ts` | Equivalencias de vocabulario para comparar servicios; no crea catálogo. |
| `service-presets.ts` | Plantillas/sugerencias de alias; no son los servicios configurados del negocio. |
| `intent-console.ts` | Consola interactiva para inspeccionar interpretaciones NLP. |

### Reglas de agenda y contratos relacionados

- `src/core/booking/reservation-intake.ts`: puente NLP → datos parciales de
  reserva y resolución canónica del servicio.
- `src/core/booking/barber-policy.ts`: barberos operativos, servicios permitidos
  y contexto de agenda por barbero.
- `src/core/booking/service-resolution.ts` y `service-validator.ts`: validación
  de identidad, negocio, estado y configuración del servicio.
- `src/core/booking/booking-date-policy.ts`: límites de fecha/horizonte.
- `src/core/booking/business-hours-validator.ts`: horario local, cierres,
  anticipación y alineación de inicio.
- `src/core/booking/appointment-schedule.ts`: intervalos, segmentos, bloques,
  ocupación y solapamiento.
- `src/core/booking/appointment-availability.ts`: huecos disponibles y
  alternativas a partir de horarios ocupados suministrados.
- `src/core/booking/reservation-summary.ts`: resumen canónico y formato de
  duración/precio.
- `src/core/time/business-time.ts`: operaciones de fecha calendario, zona
  horaria, formato y combinación fecha/hora.
- `src/core/types.ts`: modelos y uniones compartidos.
- `src/core/reservations/`: puertos/adaptadores de reservas y calendario, más
  retención.
- `src/core/messaging/`: procesamiento durable de mensajes, adyacente pero
  separado del diálogo.

## 9. Pruebas y procedimiento de cambio

Ubica una regresión en la capa más cercana a la regla y después valida la
integración:

- Cambios NLP: `tests/core/nlp/` (detector, política, extractor, fechas,
  servicios, normalización, correcciones) y `tests/core/booking/reservation-intake.test.ts`.
- Enrutado y conversación: `tests/core/conversation/`; para comportamiento de
  punta a punta, empezar por `coordinator.test.ts` y añadir regresión al
  archivo específico del tema (barberos, catálogo, expiración, cortesía,
  opciones numéricas, hora ambigua, ciclo de vida).
- Agenda/fechas: `tests/core/booking/` y `tests/core/time/business-time.test.ts`.
- Persistencia: pruebas `memory-store`, `sqlite-store` y
  `sqlite-reservation-repository`; usa almacenamiento aislado, no cuentas reales.
- Multi-barbero: `coordinator-barber.test.ts`,
  `memory-reservation-calendar.test.ts` y pruebas de solapamiento/idempotencia
  en repositorios en memoria y SQLite.
- Cola/transporte: `tests/core/messaging/`; no vuelvas a implementar FIFO,
  deduplicación ni reintentos en el coordinador.

Comandos desde la raíz:

```powershell
npx vitest run tests/core/nlp tests/core/booking tests/core/time
npx vitest run tests/core/conversation
npm test
npm run build
git diff --check
```

Para una modificación conversacional:

1. Identifica si la regla pertenece a NLP, agenda, flujo, puerto o adaptador.
2. Busca un helper/contrato existente antes de añadir lógica; mantén una única
   fuente de verdad.
3. Añade pruebas de comportamiento positivo, negación/ambigüedad y estado
   pertinente. En flujos, prueba el turno anterior y el posterior al cambio.
4. Inyecta reloj, repositorio y calendario de prueba; no conectes servicios
   reales durante pruebas automáticas.
5. Ejecuta primero pruebas enfocadas, después suite y build. Actualiza esta
   guía si cambian rutas, responsabilidades, estados o reglas observables.
