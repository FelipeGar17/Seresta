# Guía técnica del núcleo conversacional

Referencia para modificar el dominio conversacional sin duplicar reglas NLP,
mezclar conectores con el núcleo ni romper la persistencia de los borradores.
Las reglas de producto están en `DocumentoInicial.md`; esta guía describe cómo
encontrar y cambiar el comportamiento existente.

## Límites de responsabilidad

- `packages/core/src/` contiene modelos, perfiles multi-rubro, análisis NLP,
  reglas de reserva, conversación y contratos puros de persistencia/agenda. No
  debe depender de SQLite, WhatsApp, Google Calendar, Electron, Cloudflare ni
  IA generativa.
- `apps/local/src/` compone el runtime local, conectores y adaptadores SQLite.
- `apps/intermediario/src/` compone Cloudflare Workers, D1, Cloud API y Calendar REST.
- `packages/core/src/config/` valida `ConfiguracionNegocio` y expone los
  perfiles de rubro (`business-profiles.ts`) compartidos entre el núcleo y las
  aplicaciones.

## Recorrido de un mensaje

1. `src/core/conversation/coordinator.ts` carga o crea la conversación, evita
   duplicados, analiza el mensaje y enruta cortesía, cancelación, catálogo,
   reserva o consulta independiente de disponibilidad.
2. `src/core/booking/reservation-intake.ts` llama al análisis NLP compartido.
   `src/core/nlp/message-analysis.ts` aplica la normalización/corrección una
   sola vez y comparte el resultado entre detector y extractor.
3. `src/core/conversation/booking-flow.ts` mantiene el borrador, valida los
   datos, presenta el resumen y exige las confirmaciones explícitas previstas
   antes de crear la reserva.
4. `src/core/conversation/availability-inquiry-flow.ts` consulta huecos sin
   crear una cita. Solo entra al flujo de reserva si el cliente lo pide.
5. `src/core/booking/` valida servicio, fecha, franja, cierres y solapamientos.
   `src/core/time/business-time.ts` es la fuente de verdad para fechas e
   instantes en la zona horaria del negocio.
6. `src/core/reservations/` consulta o reclama reservas mediante contratos.
   Los conectores implementan `ReservationCalendar`; el núcleo no accede a
   Google Calendar directamente.

## Mapa de módulos

| Ruta | Responsabilidad |
| --- | --- |
| `src/core/types.ts` | Modelos de configuración, conversación, borrador y reserva. |
| `src/core/nlp/` | Normalización, intención, extracción de datos y fechas. |
| `src/core/booking/reservation-intake.ts` | Adaptar el análisis NLP al catálogo del negocio. |
| `src/core/booking/barber-policy.ts` | Resolver barberos activos, servicios permitidos y contexto de agenda por barbero. |
| `src/core/conversation/coordinator.ts` | Enrutado, continuidad, selección/cambio de barbero y coordinación de flujos. |
| `src/core/conversation/reservation-progress.ts` | Orden y campos requeridos del borrador; invalidación de datos derivados. |
| `src/core/conversation/booking-flow.ts` | Captura, disponibilidad y confirmación de reservas. |
| `src/core/conversation/availability-inquiry-flow.ts` | Consultas independientes de disponibilidad. |
| `src/core/conversation/barber-selection.ts` | Reconocimiento de nombres y solicitudes de cambio de barbero. |
| `src/core/conversation/offered-options.ts` | Opciones numeradas válidas solo cuando el bot acaba de ofrecerlas. |
| `src/core/conversation/booking-replies.ts` | Prompts, opciones y textos de reserva. |
| `src/core/conversation/cancellation-flow.ts` | Selección y cancelación de citas confirmadas. |
| `src/core/booking/reservation-summary.ts` | Resumen legible de la cita, con barbero cuando existe. |
| `src/core/reservations/reservation-repository.ts` | Contrato e invariantes de persistencia de reservas. |
| `src/core/reservations/memory-reservation-repository.ts` | Repositorio de reservas en memoria para el núcleo/pruebas. |
| `src/core/reservations/sqlite-reservation-repository.ts` | Repositorio SQLite del runtime local. |
| `src/core/reservations/reservation-calendar.ts` | Contrato de lectura, creación y eliminación de eventos. |
| `src/core/conversation/memory-store.ts` / `sqlite-store.ts` | Persistencia de conversaciones y borradores. |

## Contrato multi-profesional y multi-rubro

`ConfiguracionNegocio` soporta `businessType` (`'barberia' | 'peluqueria' | 'unas' | 'estetica' | 'odontologia' | 'consultorio' | 'otro'`, con `'barberia'` por defecto) y `staffLabel` (`{ singular, plural }`) opcionales. `load-config.ts` acepta `barberos`, `profesionales` o `equipo`, mapeándolos al contrato interno `barbers` (`BarberConfig`) sin renombrar `barberId` ni `collecting-barber`. `packages/core/src/config/business-profiles.ts` centraliza `getStaffLabel(business)`, iconos, plantillas de servicios sugeridos y sinónimos de cambio de profesional.

- Si hay varios barberos activos con calendario, la reserva y la consulta
  independiente piden elegir uno; no se asigna el primero arbitrariamente.
- Con un solo barbero operativo, se selecciona automáticamente. Una opción
  numérica solo se acepta si corresponde al último menú ofrecido.
- `ReservationData.barberId` conserva la elección durante el borrador y
  `Reservation.barberId` la conserva después de confirmar. Los repositorios
  guardan el payload completo; este campo no requiere una columna adicional.
- El cambio explícito de barbero limpia las horas derivadas y vuelve a validar
  la disponibilidad. Si el servicio no está permitido, se descarta y se vuelve
  a preguntar por un servicio válido.
- El contexto pasado al contrato de agenda conserva cierres generales y
  reemplaza calendario/horario por los del barbero. El conector debe usar el
  `googleCalendarId` recibido; nunca elegir un calendario global alterno.
- Reservas de barberos distintos pueden ocupar la misma hora. Las reservas
  antiguas sin `barberId` siguen bloqueando de forma conservadora. La
  configuración debe evitar compartir accidentalmente un calendario entre
  barberos si se espera disponibilidad independiente.
- Las citas confirmadas identifican al barbero en el mensaje y se cancelan
  contra su calendario configurado, aunque esté archivado. No se implementa
  reprogramación de citas confirmadas. La recuperación/migración de reservas
  históricas sin `barberId` queda fuera de esta implementación.

## Invariantes de conversación

- La intención responde qué solicita el cliente; el extractor solo aporta
  datos reconocidos. No convertir una ambigüedad en una elección arbitraria.
- No decidir afirmativos aislados buscando palabras en el mensaje saliente
  completo. Resolverlos según el estado y la pregunta actual; conservar el
  doble paso de confirmación de la reserva.
- El borrador vence tras 10 minutos sin respuesta; cada mensaje renueva el
  vencimiento. Una cita confirmada sigue cancelable después de vencer la
  conversación.
- `pending` es provisional. Solo se vuelve `confirmed` tras la aceptación
  explícita y la creación correcta del evento.
- `createPendingIfAvailable` reclama el horario atómicamente. No permitir
  solapamientos del mismo barbero ni confirmar sin disponibilidad consultada.
- Cierres generales siempre aplican; horarios locales se resuelven en
  `business-time.ts`. Nunca interpretar una fecha calendario como instante ni
  redondear una hora no alineada.
- Una consulta de disponibilidad no crea reservas. Durante una reserva activa,
  conservar sus datos válidos al contestar preguntas de catálogo.
- Mantener una sola burbuja de respuesta por turno y emojis moderados. No
  enviar datos de clientes a servicios externos desde NLP o el núcleo.

## Cómo hacer cambios y verificarlos

1. Identificar el flujo y cambiar la regla en su módulo dueño; evitar repetir
   extracción, selección de servicio o validación en el coordinador.
2. Agregar regresiones a `tests/core/` para el comportamiento introducido,
   incluyendo negaciones/ambigüedades cuando se cambie NLP.
3. Ejecutar primero las pruebas del módulo afectado y luego `npm test`,
   `npm run build` y `git diff --check`.
4. Las pruebas automatizadas no deben iniciar WhatsApp ni Google Calendar
   reales. Las pruebas bajo `tests/whatsapp-web/` son manuales y aisladas.

### Pruebas de referencia

- `tests/core/conversation/coordinator-barber.test.ts` y
  `tests/core/conversation/coordinator-business-types.test.ts`: selección,
  cambio, etiquetas multi-rubro, agenda y catálogo de servicios por profesional.
- `tests/core/conversation/coordinator.test.ts` y
  `tests/core/conversation/coordinator-lifecycle.test.ts`: reserva, cambio de
  datos, confirmación y cancelación.
- `tests/core/reservations/reservation-repository.test.ts` y
  `tests/core/reservations/sqlite-reservation-repository.test.ts`: colisiones,
  idempotencia y solapamientos por barbero.
- `tests/core/reservations/memory-reservation-calendar.test.ts`: aislamiento
  de disponibilidad por calendario en memoria.
