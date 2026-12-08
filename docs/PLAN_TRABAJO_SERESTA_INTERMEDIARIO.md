# Plan de trabajo: Seresta Intermediario

**Estado:** Fase 1 en progreso. El spike Cloudflare y el procesamiento
sintético avanzan; no hay una integración de producto lista para clientes ni
una decisión de alojamiento de producción.
**Última actualización:** 7 de diciembre de 2026
**Alcance:** producto 2 de Seresta. Este documento registra decisiones de
producto, dependencias, entregables y criterios de aceptación. El trabajo se
implementará y aceptará fase por fase; la arquitectura de producción sigue
pendiente de los resultados de la prueba técnica.

## 1. Objetivo

Ofrecer un asistente de citas por WhatsApp llamado **Seresta**. En el producto
Intermediario, los clientes escriben al número central de WhatsApp Business de
Seresta. El sistema identifica el local, conversa con el cliente, registra la
cita en el Google Calendar autorizado por el propietario y permite que el
propietario comparta los calendarios con sus trabajadores o secretaria.

La primera versión de este producto se configura desde el sitio web de Seresta.
El registro inicial por WhatsApp se considera una mejora futura, no parte del
MVP.

## 2. Productos y límites

| Producto | Descripción | Alcance de este plan |
|---|---|---|
| **Seresta Local** | Runtime instalado en el equipo del negocio, con `whatsapp-web.js`, sesión local y configuración local. | Se conserva su comportamiento. No debe pedir ID de local ni depender del servicio alojado. |
| **Seresta Intermediario** | Un número central de WhatsApp Business de Seresta; los enlaces identifican el local y Seresta opera su agenda. | Es el único producto que se planeará e implementará en esta etapa. |
| **Seresta con número del negocio** | Cada empresa conecta su propio número y utiliza el motor de Seresta. | Fuera del MVP por las limitaciones actuales con Meta. Se deja como posible extensión, no se implementa. |

`package.json` describe dependencias y comandos; no debe decidir a qué producto
pertenece un mensaje. La versión Local y el servicio Intermediario tendrán
composiciones de ejecución/configuraciones separadas. Compartirán el núcleo
conversacional cuando sea posible, sin compartir estado o configuración de un
negocio por accidente.

## 3. Decisiones acordadas

### Registro y local

- El propietario se registra inicialmente en el sitio web de Seresta (no en
  Meta) e ingresa el número de WhatsApp al que quiere vincular su cuenta.
- El propietario configura el local, sus trabajadores, catálogo, horarios y
  políticas; además autoriza su cuenta de Google.
- Tras completar el formulario, el portal registra la solicitud y ofrece abrir
  el chat del número central con un mensaje prellenado para verificar el alta.
  Abrir el enlace no envía el mensaje: el propietario debe revisarlo y enviarlo.
- Seresta vincula el chat solo si encuentra un alta pendiente válida y el
  remitente coincide con el número declarado. El texto prellenado y el ID del
  local no prueban identidad por sí solos; usar un código de activación
  aleatorio, de un solo uso y con vencimiento, validado en el servidor.
- Después de verificar el alta y confirmar que Calendar quedó configurado,
  Seresta envía al propietario el enlace para compartir con clientes,
  instrucciones de uso y comandos disponibles. Los enlaces a calendarios deben
  requerir la cuenta/permisos autorizados; no hacerlos públicos. Preferir que
  el portal autenticado muestre los enlaces privados de Calendar.
- Se lanza primero en Colombia.
- Seresta crea un calendario de Google por trabajador dentro de la cuenta
  autorizada por el propietario. No se conectará una cuenta Google por
  trabajador.
- El propietario decide desde Google si comparte cada calendario con un
  trabajador como lector o editor, o si lo administra una secretaria.
- El propietario podrá editar desde el sitio los datos básicos, trabajadores,
  servicios, horarios y conexión de Calendar.
- El catálogo de servicios es común al local; el propietario indica cuáles
  ofrece cada trabajador. Cada trabajador tiene sus propios horarios y
  calendario.
- Los eventos ocupados existentes en el calendario del trabajador bloquean
  disponibilidad.

### Enlaces y selección del local

- Cada local recibe un enlace de WhatsApp al número central de Seresta con un
  mensaje prellenado que identifica el local mediante un código público de
  enrutamiento, separado del `businessId` interno. Si el cliente modifica o
  elimina el código, podrá buscar el local por nombre.
- Un cliente que no use el enlace puede buscar por el nombre del local. Si hay
  más de una coincidencia, se le pide la ciudad y confirma el resultado antes
  de asociar el flujo con ese local.
- Después de crear correctamente una cita confirmada en Calendar, Seresta
  recuerda ese local como el último local del cliente durante 30 días. Esto
  representa una cita confirmada, no una verificación de asistencia.
- Un código de enlace o un local identificado explícitamente en el mensaje
  prevalece sobre el recuerdo. Si el código y el nombre apuntan a locales
  distintos, Seresta pide aclaración; si no hay selección explícita, propone el
  último local vigente y espera confirmación.
- Si el cliente vuelve mientras ese recuerdo siga vigente y no identifica otro
  local, Seresta le pregunta si desea usar el mismo; nunca lo selecciona sin
  confirmación. Si confirma una cita en otro local, este reemplaza al recordado.
- No se reanuda el estado de una conversación vencida. El control de la
  despedida inicia un flujo nuevo e identifica el local, sin recuperar el
  borrador anterior.

### Citas y conversación

- El cliente selecciona el trabajador y confirma la cita; al confirmarse, se
  crea el evento en el Calendar de ese trabajador. No hay aprobación manual
  adicional del barbero.
- El MVP incluye agendar, consultar disponibilidad, consultar servicios y
  precios, y cancelar citas confirmadas. **Reprogramar** queda fuera del MVP.
- No se permite más de **3 citas creadas por número de cliente por día**, en
  total entre todos los locales. El conteo se incrementa al crearse el evento
  en Google Calendar. Cancelar una cita no devuelve ese cupo.
- El contador diario usa la zona horaria del negocio. Como el lanzamiento es
  en Colombia, la política inicial deberá validar y estandarizar el uso de
  `America/Bogota`.
- No se establece un límite diario de cancelaciones.
- Una cita no confirmada no debe persistir como cita en Calendar. Si pasan 10
  minutos desde el último mensaje del bot sin que el cliente confirme, Seresta
  libera el borrador, cierra el flujo y envía una despedida.
- La despedida incluye un control para volver a iniciar con el mismo local.
  La selección debe llevar el identificador de enrutamiento del local de ese
  flujo, sin requerir que el cliente copie el ID; el nuevo contacto no restaura
  el estado conversacional que ya venció.
- Preferir que el cliente inicie el contacto desde el enlace del local y
  escriba primero al número central. Diseñar el recorrido para aprovechar esa
  interacción iniciada por el usuario; evitar abrir conversaciones proactivas
  si no son necesarias y respetar consentimiento, ventanas y plantillas.
- Priorizar botones/listas interactivos para guiar selecciones sencillas y
  evaluar Flows cuando mejoren la accesibilidad o reduzcan errores. Mantener
  una alternativa completa por texto. El nombre, una hora específica y el
  teléfono si no se obtiene del mensaje pueden requerir respuesta escrita.
- Propuesta inicial de UX: menú corto con botones/lista para Agendar, Consultar
  y Cancelar; al elegir Agendar, ofrecer en un solo mensaje un botón para abrir
  el Flow y explicar que también puede continuar escribiendo. En la primera
  versión, mantener consulta y cancelación en texto con controles interactivos
  puntuales. No usar carruseles como menú predeterminado: requieren contenido
  visual por tarjeta y no aportan por sí mismos a elegir una cita.
- El cliente puede cancelar citas confirmadas; el número máximo de citas
  futuras simultáneas y las reglas de anticipación para cancelar aún deben
  precisarse.

### Datos y notificaciones

- Google Calendar es la fuente de verdad de la agenda. Seresta guardará la
  referencia durable mínima de la reserva (por ejemplo, IDs del evento/reserva,
  estado e idempotencia), no una copia completa del historial, salvo que luego
  se acuerde lo contrario.
- La bandeja durable de mensajes, la deduplicación y el estado temporal de
  conversación siguen siendo necesarios para reintentos y recuperación.
- El número de WhatsApp del cliente se usa como contacto de la cita cuando la
  API lo entrega. Si no se obtiene, el bot lo solicitará.
- **Al confirmar una reserva:** después de crear correctamente el evento y
  persistir la referencia de la cita, Seresta envía una confirmación al cliente
  y un aviso de nueva cita al número del propietario. El aviso al propietario
  forma parte del MVP; la cita en Calendar sigue siendo la agenda y respaldo
  operativo.
- Si falla Google Calendar o la persistencia de la reserva, no enviar una
  confirmación de éxito. Si solo falla la entrega de una notificación después
  de confirmar la cita, conservar la reserva y reintentar la notificación de
  forma idempotente mediante la bandeja/outbox.
- El cliente inicia el chat desde el enlace del local, por lo que su
  confirmación normalmente se envía dentro de la ventana abierta por ese
  contacto. El aviso al propietario puede ocurrir fuera de su ventana de
  atención: obtener su consentimiento explícito y, cuando corresponda, usar una
  plantilla aprobada. No depender de que el propietario haya escrito
  `/resumen` ese día para poder entregar una notificación operativa.
- El cálculo preliminar del usuario es de alrededor de **COP 2.000 mensuales
  por barbero** si cada cita genera un mensaje facturable y se ocupan
  aproximadamente 20–22 espacios diarios; es un escenario estimado, no una
  tarifa ni un costo garantizado. Dependerá de categoría, entregas, días de
  operación y precios vigentes. El cupo gratuito de mensajes de servicio se
  comparte por número central; el volumen total puede crecer con los barberos
  y citas de todos los locales.
- **Propuesta para el propietario:** permitir que escriba a Seresta, por
  ejemplo con `/resumen`, para pedir un resumen de las citas de hoy o del día
  anterior. Consultar los calendarios autorizados en tiempo real y responder
  solo al propietario o rol autorizado, comprobando el teléfono y el local
  asociado antes de revelar datos. El resumen debe limitarse a información
  operativa necesaria; recopilar o mostrar medidas/preferencias de clientes
  sería una función aparte que requiere propósito, consentimiento y retención
  definidos.
- Presentar esta opción como una ayuda recurrente para el propietario, quizá
  durante el alta o al terminar su configuración (el momento exacto está por
  decidir). El propietario inicia el mensaje, lo que puede abrir o renovar su
  ventana de atención; no prometer que cada respuesta será gratuita, pues el
  cupo de servicio y sus cargos aplican al número central compartido.
- Para el límite global y la memoria del último local se guardará el mínimo
  identificador seudonimizado asociado al número. La seudonimización no elimina
  la necesidad de proteger esos datos.
- La memoria del último local se guardará en D1 con una clave seudonimizada del
  remitente, el `businessId` y las fechas de actualización y expiración. No se
  guardarán el número/ID del remitente en claro ni el contenido de sus mensajes
  en esa tabla. La expiración se comprobará al leer y una tarea periódica
  eliminará las filas vencidas después de 30 días.
- El cliente podrá pedir que Seresta olvide sus datos. En el comportamiento
  acordado, Seresta elimina sus propios datos/asociaciones; no elimina
  automáticamente eventos del Calendar controlado por el propietario.
- El aviso de nueva cita por WhatsApp se envía al propietario, no
  automáticamente a cada trabajador. Los trabajadores pueden consultar el
  calendario conforme a los permisos que el propietario configure en Google.
- El cobro al negocio se imagina **por trabajador** y se propone limitar la
  cantidad de trabajadores según el plan. Faltan definir niveles, precios,
  tratamiento de uso variable y costos incluidos. No asumir un cupo gratuito de
  mensajes por cada trabajador: el número central y sus mensajes de servicio
  son compartidos. Los costos y límites de Google también deberán verificarse
  antes de incorporarlos al cálculo de suscripción.

## 4. Flujo objetivo

1. El propietario se registra en el sitio de Seresta, configura el local,
   trabajadores, servicios y horarios, y autoriza Google mediante OAuth.
   Seresta crea y verifica los calendarios de trabajadores antes de anunciar
   que están listos.
2. Al terminar el formulario, el portal abre (con acción del propietario) el
   chat central con texto prellenado y un código de activación temporal,
   aleatorio y de un solo uso. Seresta comprueba el alta pendiente y que el
   remitente de WhatsApp coincida con el teléfono registrado; no confía en un ID
   de negocio escrito por el usuario como prueba.
3. Tras validar el alta, Seresta responde con el enlace de clientes para ese
   local, instrucciones y comandos del propietario. Los enlaces de Calendar
   son privados y requieren la cuenta autorizada; el propietario puede
   compartir permisos desde Google.
4. El cliente abre el enlace del local, revisa el mensaje prellenado y lo
   envía. Seresta resuelve el local usando el código de enrutamiento validado,
   muestra opciones interactivas y permite seguir por texto.
5. Para reservar, el cliente puede conversar por texto o abrir el Flow
   opcional. Ambos usan las mismas reglas y el servicio de disponibilidad;
   cualquier horario mostrado se vuelve a consultar antes de confirmar.
6. Al confirmar, Seresta crea el evento en el Calendar correcto y persiste la
   referencia de reserva de forma idempotente. Solo después de que ambas
   operaciones tengan éxito se considera confirmada y se actualiza el límite
   diario global.
7. Seresta envía confirmación al cliente y aviso de nueva cita al propietario.
   La notificación al propietario requiere consentimiento y una ruta de envío
   permitida por la ventana de atención o una plantilla aprobada cuando
   corresponda. Los fallos de notificación se reintentan sin duplicar la cita.
8. El propietario gestiona permisos de Calendar para los trabajadores o la
   secretaria desde Google.

## 5. Situación técnica observada

La auditoría de `src/` encontró una base reutilizable, pero no una aplicación
multi-negocio lista para alojarse:

- `src/core/` contiene reglas conversacionales y contratos de agenda/mensajería
  sin depender directamente de WhatsApp Web o Google APIs.
- `src/connectors/whatsapp/whatsapp-connector.ts` define un contrato común, y
  `whatsapp-web-connector.ts` implementa el conector local.
- `src/index.ts` carga un único archivo de configuración, crea una conexión
  OAuth local, un calendario y un conector WhatsApp Web. No existe aún el
  ingreso de WhatsApp Business API, el webhook ni el portal de propietarios.
- El procesador recibe una configuración de negocio fija. Aunque el modelo y
  algunos repositorios ya incluyen `businessId`, el mensaje entrante no
  resuelve dinámicamente el local que debe atender.
- SQLite conserva conversaciones, bandeja de entrada y reservas. La nueva
  arquitectura debe separar los datos de negocio de la fuente de verdad de la
  agenda, sin perder recuperación, idempotencia ni deduplicación.
- El conector actual de Calendar usa tokens locales y un alcance de eventos.
  Crear calendarios por trabajador puede requerir otro alcance OAuth; hay que
  determinar el alcance mínimo y verificarlo antes de diseñar el consentimiento.
- El proyecto OAuth actual está en modo `Testing`, según la continuidad del
  proyecto. Google documenta hasta 100 usuarios de prueba y caducidad de siete
  días para autorizaciones de scopes de Calendar en ese modo. Esto no equivale
  a un límite gratuito de 100 propietarios en producción.

La suite observada durante la auditoría anterior pasó **824 pruebas en 46
archivos**, y `npm run build` pasó. El árbol de trabajo ya estaba modificado.
Este documento no cambia ni revierte esos cambios.

## 6. Arquitectura objetivo a evaluar

```text
Sitio Seresta
  ├─ Registro / acceso del propietario
  ├─ Configuración del local y trabajadores
  └─ Autorización Google OAuth

WhatsApp Business central
  └─ Webhook → bandeja durable → resolver local → procesador → núcleo
                                                ├─ Calendar del trabajador
                                                └─ WhatsApp Business API
```

- Mantener una composición para el runtime local y otra para el servicio
  Intermediario. No hacer que el runtime local dependa de la base online ni del
  ID público del local.
- Agregar adaptadores/puertos para la API de WhatsApp, webhooks, Calendar por
  negocio y almacenamiento alojado. El núcleo recibe contexto de negocio
  resuelto; no consulta directamente una base SaaS ni conoce Meta.
- Resolver `businessId` antes de enviar el mensaje a la conversación. Mantener
  el aislamiento en colas, conversaciones, calendarios y registros.
- Tratar Google Calendar como agenda canónica; usar la base de Seresta para
  registro del local, trabajadores, OAuth, configuración, asociaciones mínimas
  de clientes, cupos diarios e infraestructura durable de mensajes.
- El control para iniciar un flujo nuevo puede llevar el local en el
  ID/payload del botón interactivo que vuelve en el webhook. Se deberá validar
  el formato, evitar que datos privados viajen en el payload y no depender de
  memoria en proceso; el botón no restaura una conversación vencida.
- El cierre automático de 10 minutos requiere estado durable y un mecanismo de
  tareas programadas confiable; no debe implementarse con un `setTimeout` en
  memoria que se pierda al reiniciar.

### Alojamiento y base de datos

Cloudflare se eligió para la primera prueba técnica, no para producción. La web
de iQFeeDex ya está desplegada en Cloudflare, pero el repositorio auditado no
contiene su frontend. Se propone mantener la web pública en el alojamiento
actual y comprobar qué componentes sirven mejor el portal y el runtime:

| Opción | Componentes | Ventajas | Costos/riesgos a validar |
|---|---|---|---|
| **Cloudflare (preferida para la prueba técnica)** | Mantener el sitio actual en Cloudflare; evaluar Pages o Worker Static Assets para el portal; Workers para API, OAuth y webhook; D1 para SQL; Workflows o Cron para vencimientos y tareas durables. | Ya usan Cloudflare; encaja con webhooks HTTP; no requiere proceso Node siempre activo; D1 usa SQL compatible con SQLite; Workflows persiste pasos y esperas. | El proyecto usa `better-sqlite3`, que no se debe asumir compatible con Workers: hay que crear y probar un adaptador D1. Revisar compatibilidad de `googleapis`, límites y costos; las cuotas gratuitas son límites operativos, no una garantía de servicio sin costo. |
| **Servicio Node.js administrado** | Mantener el portal en Cloudflare; alojar API/webhook en un contenedor o servicio Node con PostgreSQL administrado y cola/tareas programadas. | Runtime Node conocido y más compatible con el código existente; persistencia relacional administrada. | Aún requiere reemplazar SQLite local para el servicio multi-instancia; agrega proveedor, base, copias, secretos, alertas y costo mínimo. |
| **Un único Node.js con SQLite persistente** | Contenedor Node y disco persistente para el piloto. | Menor migración inmediata de almacenamiento. | Una sola instancia, límites de concurrencia/escala, copias y recuperación. No se recomienda como arquitectura final del SaaS sin validar sus límites. |

**Decisión provisional acordada:** probar primero Cloudflare. Pages o Worker
Static Assets para el portal, Workers para API/webhook, D1 para SQL y Workflows
o Cron para vencimientos son componentes candidatos, no una arquitectura de
producción ya cerrada. Si la compatibilidad de dependencias, la duración de
tareas o la persistencia exigen demasiadas concesiones, evaluar Node.js
administrado para el backend; no migrar el producto local.

Como referencia consultada el 7 de noviembre de 2026, la documentación oficial
publica un plan Workers Paid desde 5 USD/mes por cuenta, límites de Workers y
cuotas separadas para D1/Queues. El plan gratuito de D1 incluye límites diarios
y de almacenamiento; al alcanzar ciertos límites las consultas pueden fallar.
Revalidar los valores y calcular el costo con tráfico y tareas reales antes de
ofrecer el producto. Referencias: [precios de Workers](https://developers.cloudflare.com/workers/platform/pricing/),
[precios de D1](https://developers.cloudflare.com/d1/platform/pricing/),
[límites de D1](https://developers.cloudflare.com/d1/platform/limits/),
[Workflows](https://developers.cloudflare.com/workflows/) y
[Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/).

Los límites gratuitos compartidos por el propietario coinciden en lo principal
con la documentación consultada el 29 de octubre de 2026:

| Servicio | Límites gratuitos relevantes | Implicación para Seresta |
|---|---|---|
| Workers | 100.000 solicitudes/día, 10 ms de CPU por solicitud, 128 MB por isolate, 50 subsolicitudes por solicitud, 100 Workers y 5 Cron Triggers por cuenta. | Esperar un `fetch()` de Google no consume CPU, pero el código sí. El webhook puede encajar; medir procesamiento, subsolicitudes y ejecuciones reales. Cinco Cron Triggers son por cuenta, no uno por cliente. |
| D1 | 5 millones de filas leídas/día, 100.000 escritas/día y 500 MB por base de datos en Free; límites y unidades pueden cambiar. | Medir lecturas/escrituras y crear índices; al agotar límites de Free las consultas dejan de ejecutarse hasta el reinicio o cambio de plan. |
| Pages | Archivos estáticos sin cuota por solicitudes/banda, 500 builds/mes, una build simultánea, 20 minutos por build, 20.000 archivos y 25 MiB por archivo. | Los recursos estáticos son adecuados para marketing/portal; cualquier Pages Function cuenta contra las cuotas de Workers. |

Verificar límites exactos en la cuenta y el tipo de despliegue. El URL actual
termina en `workers.dev`, pero el repositorio de marketing contiene un sitio
estático (`index.html`, `_headers`, `assets/`, `productos/`, `legal/`); aún falta
confirmar si se publica como Worker Static Assets, Pages u otro flujo. Fuentes:
[límites de Workers](https://developers.cloudflare.com/workers/platform/limits/),
[límites de Pages](https://developers.cloudflare.com/pages/platform/limits/),
[precios de Pages Functions](https://developers.cloudflare.com/pages/functions/pricing/),
[precios de Workers](https://developers.cloudflare.com/workers/platform/pricing/) y
[precios de D1](https://developers.cloudflare.com/d1/platform/pricing/).

La caducidad de diez minutos debe sobrevivir reinicios. Comparar:

- **Workflow durable:** esperar hasta la caducidad y enviar el cierre con
  reintentos; al llegar un nuevo mensaje, cancelar/invalidar la espera anterior.
- **Vencimientos en D1 + Cron:** consultar periódicamente los flujos vencidos.
  Puede enviar el cierre hasta un intervalo de Cron después de los diez minutos,
  por lo que requiere acordar la tolerancia.

No usar `setTimeout` en memoria como único mecanismo. El servicio de WhatsApp
Business recibe eventos por webhook; no necesita mantener el navegador o la
sesión persistente que usa el producto local.

## 7. Ejecución ágil y fases de entrega

### Meta del producto

Un propietario en Colombia puede registrarse, configurar un local y sus
trabajadores, conectar Google Calendar, compartir un enlace central de Seresta
y recibir citas correctas en el calendario elegido. Los clientes pueden
consultar, reservar y cancelar por WhatsApp. Ningún dato o acción de un local
puede filtrarse a otro, y Seresta Local continúa funcionando como antes.

### Scrum ligero para este proyecto

- **Product Owner:** el usuario decide prioridades, políticas del producto y
  acepta o rechaza cada entregable.
- **Facilitación técnica/Scrum Master:** en cada fase organizaré el objetivo,
  dependencias, historias, criterios de aceptación, riesgos y evidencia de
  pruebas. No cerraré decisiones de negocio por suposición.
- Las fases son incrementos comprobables, no estimaciones de calendario. Cada
  fase se divide en historias pequeñas y puede ocupar una o varias iteraciones.
- Historias con el formato «Como [actor], quiero [capacidad], para
  [beneficio]» y criterios comprobables, preferiblemente Given/When/Then.
- Tablero sugerido: `Backlog → Ready → In progress → Review → Done`; agregar
  `Blocked` cuando dependa de Meta, Google o una decisión externa. No crear
  tickets en un repositorio remoto hasta acordar el tablero y tener acceso.
- Al inicio de cada iteración se acuerda un objetivo pequeño. Al final se
  demuestra el entregable con pruebas/evidencia, el Product Owner lo acepta y
  se registra lo aprendido para la siguiente fase.

**Definition of Ready:** historia priorizada, alcance claro, criterios de
aceptación medibles, dependencias conocidas y riesgos de datos/seguridad
identificados.

**Definition of Done:** criterios de aceptación satisfechos; pruebas
pertinentes y build pasan; documentación/comandos actualizados; errores
visibles; revisión de aislamiento entre locales y privacidad cuando aplique;
`git diff --check` limpio. Las integraciones reales con WhatsApp y Calendar no
se ejecutan en la suite automática. Un entregable que requiera verificación
manual queda marcado como pendiente hasta que realmente se pruebe.

### Tecnologías existentes y decisiones todavía abiertas

- La base actual es TypeScript ESM estricto. Ya están instalados `vitest`,
  `googleapis`, `better-sqlite3` y `whatsapp-web.js`.
- `better-sqlite3` y `whatsapp-web.js` pertenecen al runtime local: no se
  importan desde el Worker ni se reemplazan en ese producto.
- Para Cloudflare, evaluar Wrangler, bindings nativos de D1 y APIs estándar
  (`fetch`, Web Crypto). No añadir ORM o librería de auth antes de la prueba de
  compatibilidad y una decisión explícita.
- Probar si `googleapis` funciona de forma segura en Workers. Si no, preferir
  una biblioteca compatible u OAuth/Calendar REST oficial; no reimplementar
  OAuth sin una decisión y revisión de seguridad.
- El sitio público actual es estático y no muestra `package.json`; el
  framework del portal autenticado no está decidido. React/Vite puede
  evaluarse como candidato, no es una decisión tomada.
- Para Meta, empezar con el webhook y la API Graph oficial mediante `fetch` y
  Web Crypto; agregar SDK solo si aporta valor y es compatible.

### Restricciones de arquitectura para todas las fases

- **Seresta Local es una línea de producto que debe seguir funcionando.** Su
  composición actual (`src/index.ts`), configuración local, `whatsapp-web.js`,
  `LocalAuth`, almacenamiento SQLite, conexión local de Google Calendar,
  arranque/cierre y flujos existentes no se reemplazan por la versión
  Intermediario. Todo cambio a una regla compartida debe incluir pruebas de
  regresión para Local.
- `src/core/` contiene lógica de negocio y contratos independientes del
  producto/proveedor. No importar allí `whatsapp-web.js`, SDK de Meta,
  `googleapis`, `better-sqlite3`, D1 ni detalles de Workers. Los conectores
  convierten payloads externos al contrato común; las composiciones seleccionan
  conector, almacenamiento y políticas.
- Mantener una composición identificable para Local y crear otra para
  Intermediario. **No seleccionar el producto con `package.json` ni con una
  bandera que mezcle ambos runtimes**; el Intermediario no debe pedir datos de
  tenant al usuario de Local ni compartir su base, sesión o credenciales.
- Reutilizar los flujos que tengan la misma regla de negocio (por ejemplo,
  disponibilidad, reserva y cancelación) desde el núcleo. El alta del local,
  OAuth web, resolución de tenant y políticas del número central pertenecen a
  la aplicación Intermediario. Si la regla cambia por producto, inyectar una
  política/contexto explícito, no ramificar el núcleo con comprobaciones
  dispersas de “producto actual”.
- La versión futura con números propios queda fuera del MVP. Mantener contratos
  neutrales que ya sean útiles para Local e Intermediario, pero no construir
  ahora un sistema de credenciales, onboarding o configuración para esa tercera
  versión sin un caso de uso aprobado.
- **No renombrar archivos en lote ni añadir comentarios como único mecanismo
  de separación.** El conector existente ya se llama
  `whatsapp-web-connector.ts` y el contrato `whatsapp-connector.ts` es
  neutral. Usar carpetas/composiciones y nombres de responsabilidad claros.
  Reservar nombres como `*-whatsapp-web` o `*-whatsapp-business-api` para
  módulos que realmente dependen de ese proveedor; renombrar solo si aclara una
  modificación necesaria, no por uniformidad. Los comentarios explican una
  restricción no obvia; las dependencias, pruebas y límites de módulos son la
  fuente de verdad.
- No guardar secretos, tokens, números de prueba privados ni PII en el plan,
  código, tests, logs, capturas o commits. No añadir una dependencia al
  `package.json` hasta que una fase demuestre que hace falta y se compruebe su
  compatibilidad/licencia/mantenimiento.

| Clasificación | Qué debería vivir ahí | Tratamiento |
|---|---|---|
| **Núcleo compartido** | Reglas de reserva, disponibilidad, servicios, fechas, cancelación y contratos de mensajes/agenda. | Reutilizar cuando la regla sea la misma. Recibir configuración/contexto explícito; no depender de WhatsApp Web, Meta, almacenamiento u OAuth concretos. |
| **Solo Seresta Local** | Composición actual, `LocalAuth`/QR, ciclo de vida de WhatsApp Web, carga de `negocio.json`, SQLite y autorización local de Calendar. | Mantener el comportamiento y los conectores existentes; no hacer que consulte tenants ni infraestructura online. Los nombres ya específicos del proveedor se conservan; no añadir `Wppweb` a cada flujo compartido. |
| **Seresta Intermediario** | Registro y acceso del propietario, OAuth web por negocio, resolución de tenant/enlace, número central, control global de citas y operación multi-tenant. | Mantener fuera del núcleo y de la composición local. Crear módulos propios cuando el caso de uso sea exclusivo; integrar servicios compartidos mediante contratos. |
| **Proveedor reutilizable en futuro** | Webhook/API Graph, normalización de payloads de WhatsApp Business y envío de mensajes. | Separarlo del Intermediario: la versión futura con números propios podría reutilizar el adaptador, pero sus credenciales y configuración por negocio quedan fuera del MVP. |

### Fase 0 — Baseline, backlog y reglas bloqueantes

**Objetivo:** saber desde qué estado real se parte y separar lo necesario para
desarrollar de lo que solo bloquea un piloto comercial.

**Trabajo:**

- Ejecutar y registrar en el árbol actual `npm test`, `npm run build` y
  `git diff --check` antes del primer cambio de producto. El dato de 824 pruebas
  corresponde a una auditoría anterior; no asumir que es el estado actual.
- Convertir los casos UC-01…UC-14 en historias y vincular cada criterio con
  pruebas unitarias, de contrato, integración o manuales.
- Resolver antes de implementar cada flujo: método de ingreso del propietario
  (separado del OAuth de Calendar), identidad del cliente cuando WhatsApp no
  entregue teléfono, regla de cancelación, máximo de citas futuras simultáneas,
  borrado/retención del identificador seudonimizado y roles del portal.
- Definir como **gates de piloto**, no necesariamente de la prueba técnica:
  aviso de privacidad/términos revisados, OAuth publicado/verificado, Meta
  habilitado para el número, política de soporte/retención y criterios de
  costo/precio.
- Mantener fuera del MVP: conexión de números propios de cada negocio,
  aprobación manual de citas, avisos directos a cada trabajador,
  reprogramación y registro inicial íntegramente por WhatsApp. El propietario
  sí confirma su alta pendiente por el chat desde el sitio. Flows visuales no
  son requisito si el texto funciona.

**Tecnología/método:** escenarios de aceptación; tablero y decisiones
registradas en este plan. Sin nuevas dependencias ni cambios de código.

**Entregable:** baseline reproducible, backlog priorizado y matriz de
decisiones `decidido / por resolver / gate de piloto`.

**Aceptación:** se conocen los resultados reales de tests/build del árbol
actual; cada historia de MVP tiene criterio de aceptación; los bloqueos están
asignados a una fase o explícitamente diferidos; el Product Owner acepta el
orden del backlog.

### Fase 1 — Prueba vertical de viabilidad en Cloudflare

**Objetivo:** comprobar las integraciones de mayor riesgo antes de reorganizar
el motor o construir el portal completo.

**Trabajo:**

- Crear una prueba aislada de Worker que recibe un webhook, valida el desafío
  y firma, persiste un ID idempotente en D1 y responde sin ejecutar el diálogo
  dentro del tiempo de respuesta del webhook.
- Probar persistencia y acceso a estado desde D1; comparar Workflows con D1 +
  Cron para un vencimiento que debe sobrevivir reinicios.
- Probar el OAuth web de Google con una cuenta de prueba y la creación/lectura
  de calendarios secundarios. Verificar scopes mínimos, refresh, revocación y
  compatibilidad de `googleapis`.
- Usar el número, ID y token de prueba de Meta ya proporcionados para la
  integración de pruebas autorizada; no registrar sus valores en este plan ni
  en el repositorio.
- Comprobar rutas/subdominio del portal independiente y límites/costo con
  datos sintéticos.
- Evaluar WhatsApp Flow/selector de fecha como experimento opcional. Si
  horarios dinámicos o compatibilidad fallan, continuar con conversación de
  texto y botones/listas disponibles.

**Tecnología candidata:** Wrangler y tipos generados para Worker/D1; D1 nativo
o librería compatible; `fetch`/Web Crypto; `googleapis` existente solo si pasa
la prueba. No copiar `better-sqlite3` al Worker.

**Entregable:** spike ejecutable y una decisión de arquitectura breve con
resultados, límites, riesgos y recomendación `go / ajustar / usar Node.js`.

**Aceptación:** se demuestra webhook verificado, persistencia idempotente,
OAuth/calendario y una espera durable en entornos de prueba; se documenta qué
no funciona y qué cuesta. Todas las pruebas automatizadas usan mocks o
fixtures. Las pruebas manuales con cuentas externas se hacen aparte y con
autorización; nunca con datos reales de clientes.

#### Registro de avance — 9 de noviembre de 2026

Se inició el spike aislado en
[`spikes/cloudflare-viability/`](./spikes/cloudflare-viability/). No se tocó la
composición ni los conectores de Seresta Local.

- **Baseline:** `npm test` pasó 824/824 pruebas, `npm run build` pasó y
  `git diff --check` pasó antes de los cambios del spike.
- **Worker + D1 local:** Wrangler 4.159.0 creó la base local y aplicó la
  migración. Con valores sintéticos se comprobaron challenge GET válido,
  firma HMAC válida, rechazo de firma inválida, POST duplicado y persistencia
  de una sola fila. Se confirmó que solo se almacena el ID del mensaje, no el
  contacto ni el cuerpo. No se conectó Meta ni se usaron los recursos reales
  proporcionados para la prueba.
- **Tamaño/compilación:** el Worker webhook produjo un bundle de 4.58 KiB
  (1.68 KiB gzip) en `wrangler deploy --dry-run`; no se desplegó remotamente.
- **`googleapis`:** el bundle de la sonda produjo 34,787 KiB (1,030.55 KiB
  gzip). En `wrangler dev` local con `nodejs_compat` se pudieron crear
  `OAuth2` y Calendar clients y generar una URL de autorización con acceso
  offline y scope `calendar.app.created`. Esto demuestra compatibilidad básica
  del bundle/runtime, no intercambio/renovación de tokens, uso real del
  calendario ni aptitud para producción. La dependencia trae un bundle grande
  y requiere medir arranque/CPU y comparar alternativas antes de adoptarla.

#### Registro de avance — 10 de noviembre de 2026

- **Workflow vs Cron:** comparación implementada en
  [`spikes/cloudflare-viability/`](./spikes/cloudflare-viability/) con
  Wrangler 4.159.0 y D1 local. Se probaron ambos caminos con datos sintéticos:
  vencimiento, renovación de generación y protección contra el cierre de un
  estado renovado por una expiración antigua. Ambos pasaron. Para Workflows,
  una instancia vieja despertó sin cerrar la generación nueva; la nueva se
  cerró al alcanzar su propio vencimiento. Para Cron, el handler solo cerró el
  registro vencido al invocarlo, y dejó activa la nueva generación.
- **Comparación de recursos/UX:** un Cron por minuto implica aproximadamente
  1.440 ejecuciones al día por aplicación y consultas indexadas a D1; es simple
  y no crea una instancia durable por cada mensaje, pero la despedida llega
  hasta cerca de un minuto después del umbral, más la latencia operativa. Un
  Workflow permite despertar cerca del vencimiento y reintentar pasos, pero
  genera una instancia durable por expiración/mensaje, con pasos y estado
  persistido; los Workflows tienen cuotas/cargos de requests, CPU, pasos y
  almacenamiento. Los mensajes nuevos dejan instancias antiguas esperando
  hasta que despierten, aunque la generación impida que cierren el estado nuevo.
  Referencias oficiales: [desarrollo local de Workflows](https://developers.cloudflare.com/workflows/build/local-development/),
  [precios de Workflows](https://developers.cloudflare.com/workflows/reference/pricing/)
  y [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/).
- **Aclaración del Product Owner (10/nov/2026):** acepta que el cierre o
  despedida por inactividad pueda ocurrir aproximadamente un minuto después de
  los diez minutos. Su rechazo anterior se debía a que entendió que la demora
  aplicaba a las respuestas normales. Con esta aclaración, **D1 + Cron cada
  minuto es la opción provisional recomendada**, sujeta a validar recuperación,
  costos y comportamiento en el entorno real. El intervalo no garantiza un
  máximo: fallos, reintentos o latencia de plataforma pueden retrasar más el
  cierre.
- **Rendimiento de respuestas:** la respuesta a cada mensaje entrante debe
  procesarse por el camino del webhook/cola y no esperar al Cron de expiración.
  Comprobar el vencimiento al procesar un nuevo mensaje: un Cron retrasado no
  debe prolongar silenciosamente el contexto vencido.
- **Optimización del sweep local:** el Cron cierra filas vencidas con un solo
  `UPDATE` indexado y condicional en D1, no con una lectura seguida de una
  escritura por conversación. La condición de vencimiento se vuelve a evaluar
  atómicamente al actualizar, evitando cerrar una renovación que ya se guardó.
  Esto reduce round trips, pero faltan pruebas con carga y definir retención de
  los registros cerrados.
- **Pendiente antes de producción:** comprobar recuperación tras reinicio,
  solapamiento entre renovaciones y cierre, reintentos y entrega idempotente
  de la despedida, además de medir latencia y recursos con carga sintética.
  El spike solo cambia un estado local: no envía despedidas y sus endpoints no
  tienen autenticación. No desplegarlo como implementación de producto.
- **Pendiente para completar la fase:** revisar el subdominio real e integración
  manual de webhook/API Meta después de agregar y configurar el número dedicado.
  Probar solo con mensajes de prueba y autorización explícita, sin operaciones
  con clientes. La prueba OAuth real se completa en el registro del 11/nov.

**Conclusión provisional:** `go` para continuar probando Cloudflare Workers +
D1 y mantener `googleapis` como candidato, no como decisión de producción. La
prueba local de expiración quedó hecha; se recomienda provisionalmente D1 +
Cron tras la aclaración del Product Owner. La fase sigue **en progreso** hasta
validar el ciclo de vida completo y resolver los puntos externos.

#### Registro de avance — 11 de noviembre de 2026

- Se optimizó el sweep de Cron: un `UPDATE` condicional indexado reemplaza la
  lectura de filas vencidas seguida de una escritura por fila. Reduce los
  round trips a D1 y reevalúa el vencimiento dentro de la actualización
  atómica.
- **Validación local de ciclo de vida:** 25 vencimientos sintéticos se
  cerraron en una ejecución; una conversación renovada permaneció activa con
  generación 2; una expiración activa persistió en D1 local tras detener y
  reiniciar Wrangler y se cerró al ejecutar el Cron simulado.
- **Idempotencia concurrente:** se amplió la prueba del webhook para 8
  reintentos concurrentes. Después, el Worker local con secretos sintéticos
  recibió 20 entregas firmadas simultáneas con el mismo ID: todas respondieron
  HTTP 200 y D1 local confirmó una sola fila.
- **Preparación OAuth Google:** se agregó una prueba separada para cliente OAuth
  de tipo Web con `state` aleatorio de un solo uso, PKCE S256 y el scope mínimo
  `calendar.app.created`. Tras autorización explícita, crea, lee y borra un
  calendario secundario temporal, comprueba el refresh token y lo revoca; no
  persiste ni imprime tokens. Con credenciales ficticias se verificaron localmente
  URL, redirect URI, scope, PKCE y rechazo de replay de `state`; no se llamó a
  Google. El bundle de Wrangler fue 34,485 KiB (992.91 KiB gzip), reforzando que
  el peso/CPU debe medirse y compararse antes de adoptar `googleapis`.
- **OAuth Google real (autorizado por el usuario):** se completó el flujo con el
  cliente Web del usuario y una cuenta de prueba. Google aceptó el callback; la
  aplicación creó, leyó y eliminó el calendario secundario temporal, validó el
  refresh token y lo revocó. No se persistieron ni registraron tokens; D1 quedó
  con cero estados OAuth pendientes. Se eliminó `.dev.vars` después de la prueba.
  Esta validación no equivale a aprobación/verificación de producción ni a una
  integración desplegada.
- `npm test` pasó 876/876; `npm run build`,
  `npx vitest run tests/cloudflare-spike` (7/7) y los dry-runs de los Workers
  de expiración y OAuth pasaron.
  `git diff --check` solo emitió advertencias LF/CRLF conocidas.
- No se usó WhatsApp ni datos de clientes. El Worker de webhook/expiración es un
  spike local sin autenticación; no desplegarlo ni presentar el estado de
  expiración como un cierre de conversación o una despedida entregada.
- La prueba de Google sí accedió a la cuenta de prueba, pero solo creó, leyó y
  eliminó el calendario temporal acordado. Para repetir OAuth, el usuario debe
  proporcionar credenciales mediante `.dev.vars` local y autorizar esa nueva
  prueba; nunca pegar ni subir las credenciales.
- **Siguiente trabajo local:** modelar outbox, reintentos y retención para la
  futura despedida. Asegurar que un mensaje entrante después de los diez minutos
  no reactive contexto vencido aunque el Cron aún no haya corrido. El spike no
  debe enviar mensajes reales.

#### Registro de avance — 12 de noviembre de 2026

- Se separó el manejo HTTP/D1 del adaptador `WorkflowEntrypoint` para poder
  probar la lógica del spike sin cargar el runtime especial de Cloudflare en
  Vitest.
- Se agregó la migración local `0004_conversation_message_context.sql` y una
  ruta sintética `POST /message`. El UPSERT evalúa en una sola operación si la
  generación anterior sigue activa y vence en el futuro. Si el mensaje llega
  tarde, inicia una generación nueva aunque el Cron todavía no haya cerrado la
  fila; no arrastra el contexto anterior. La expiración continúa siendo
  inmediata a los diez minutos, aunque la despedida real no está implementada.
- Validación con D1/Wrangler exclusivamente local: renovación activa devolvió
  `continued`; una conversación vencida antes del Cron devolvió `new`. La
  migración local y el dry-run del Worker pasaron; la cobertura dirigida pasó
  3/3 y `npm run build` pasó. No se conectó Meta, WhatsApp ni Google.
- El usuario acordó retener solo los IDs de mensajes entrantes durante 8 días.
  Meta documenta reintentos de webhooks de hasta 7 días en el modo estándar;
  “No Storage” los reduce a una hora, pero el usuario aún no sabe si esa opción
  estará activa. Se conserva el margen de 8 días hasta confirmarlo.
- El usuario acordó 3 intentos totales para la despedida: intento inicial y
  reintentos a los 30 segundos y 2 minutos, solo ante fallos recuperables. Si la
  API acepta el envío, no se reintenta; un rechazo permanente termina en fallo.
  Un timeout queda en estado `uncertain` y no se reintenta automáticamente
  porque el proveedor pudo haber aceptado el mensaje. La reconciliación por
  webhooks de estado no está implementada.
- La migración local `0005_farewell_outbox_and_retention.sql` agrega un outbox
  único por `(conversation_id, generation)` e índice para purgar IDs vencidos.
  El Cron usa un batch D1 transaccional para encolar despedidas, cerrar
  conversaciones vencidas y eliminar IDs con más de 8 días. El outbox registra
  estados sintéticos (`pending`, `submitted`, `failed`, `uncertain`); no incluye
  remitente ni contenido y no envía mensajes.
- Validación de esta iteración: migración 0005 aplicada a D1 local; un Cron
  sintético encoló una despedida por generación; se comprobaron estados
  aceptado, reintento a los 30 s, segundo reintento a los 2 min, fallo terminal
  al tercer intento y timeout incierto sin reintento. El Cron eliminó el ID de
  9 días y conservó el ID de 1 día. Se agregaron pruebas automatizadas con
  SQLite en memoria para el batch, la idempotencia de la cola, la retención y
  los límites de reintento. `npm test` pasó 885/885; `npm run build`, el dry-run
  de Wrangler y `git diff --check` pasaron. No se usaron cuentas ni datos reales.
- **Pendiente:** decidir retención de registros terminales del outbox antes de
  usar datos reales; implementar el adaptador de envío y la clasificación real
  de respuestas de Meta después de agregar el número dedicado; reconciliar
  estados inciertos. No desplegar este spike sin controles de autenticación y
  seguridad.
- **Siguiente trabajo:** revisar recuperación/idempotencia bajo ejecuciones
  concurrentes con datos sintéticos. Antes de usar datos reales, definir cuánto
  conservar filas terminales del outbox y verificar el modo “No Storage” de la
  cuenta. La despedida real y la reconciliación de estados inciertos siguen
  fuera del spike.
- **Meta — 12 de noviembre:** el usuario confirmó que Meta aprobó la verificación
  del negocio. Falta agregar/configurar el número dedicado; esto todavía no
  valida el webhook, los permisos de envío ni la integración del producto.

### Fase 2 — Límites de aplicación y contexto multi-local

**Objetivo:** permitir que el mismo núcleo atienda al runtime local y al
producto Intermediario sin mezclar configuración, identidad ni estado.

**Trabajo:**

- Conservar `src/index.ts` y el camino WhatsApp Web como composición local;
  agregar una composición alojada sin importar dependencias Cloudflare en
  `src/core/`.
- Definir el sobre normalizado de mensaje, proveedor, ID externo, identidad
  de conversación, respuesta interactiva y `businessId` resuelto.
- Cambiar la frontera del procesador para recibir el contexto/configuración
  correcta por conversación; no usar un negocio global en el servicio SaaS.
- Definir claves de conversación y deduplicación que distingan proveedor,
  contacto y contexto de local; resolver tenant antes de cualquier acceso a
  configuración o Calendar.
- Implementar puertos/adaptadores para mensajería, persistencia y agenda.
  Evitar mover todos los archivos existentes solo por estética.

**Tecnología/método:** arquitectura de puertos y adaptadores; TypeScript y
contratos existentes; Vitest para pruebas unitarias y de contrato.

**Entregable:** frontera local/intermediario y contratos de mensaje/contexto
documentados e implementados.

**Aceptación:** los tests/build de Seresta Local pasan; una conversación puede
recibir contextos distintos por local; pruebas con dos locales demuestran que
no se comparte conversación/configuración; el core no importa SDK de Meta,
Cloudflare ni almacenamiento concreto.

### Fase 3 — Cuenta del propietario, local y portal de configuración

**Objetivo:** que un propietario pueda entrar al portal y dejar listo un local
sin que todavía tenga que atender clientes.

**Trabajo:**

- Decidir e implementar autenticación de la cuenta del portal (separada del
  consentimiento OAuth de Google Calendar), recuperación de acceso y sesión.
- Modelar local/tenant, trabajadores, servicios, relación servicio-trabajador,
  horarios y estados de configuración con migraciones versionadas.
- Implementar registro, edición, validación y aislamiento de datos; inicialmente
  solo rol propietario salvo que se acuerde otro rol.
- Crear la página pública de Seresta dentro del sitio iQFeeDex y el portal
  como aplicación separada bajo el subdominio aprobado.
- Definir qué información es pública, cuál es privada y cómo se evita exponer
  identificadores o secretos.

**Tecnología candidata:** repositorios D1 detrás de los contratos; SQL
versionado; frontend TypeScript (evaluar React/Vite); elegir proveedor/librería
de auth compatible con Workers antes de implementarlo. No guardar tokens de
Google en esta fase.

**Entregable:** propietario autenticado puede crear y editar un local,
trabajadores, servicios y horarios en un ambiente de prueba.

**Aceptación:** flujos de registro/edición y validaciones comprobados; dos
propietarios no pueden leer ni modificar los datos del otro; las rutas privadas
exigen autorización en servidor; el portal indica claramente estados y errores.

### Fase 4 — OAuth Google y calendarios por trabajador

**Objetivo:** conectar la cuenta del propietario y crear los calendarios que
usará el motor.

**Trabajo:**

- Implementar consentimiento OAuth web con `state`, redirect URI controlado,
  scopes mínimos, estado de conexión, refresh y revocación.
- Crear un calendario por trabajador y persistir solo la relación necesaria
  entre tenant, trabajador y Calendar ID.
- Consultar eventos ocupados y crear/eliminar eventos sin confirmar éxito
  antes de recibir respuesta de Google.
- Diseñar almacenamiento cifrado para refresh tokens y rotación de claves;
  secretos de aplicación no sustituyen el cifrado de tokens por propietario.
- Mostrar en portal conectado, requiere reconexión y error sin revelar tokens.

**Tecnología candidata:** `googleapis` ya instalado si la Fase 1 confirma
compatibilidad; en caso contrario, adaptador a API REST oficial compatible con
Workers. Repositorio y cifrado aislados del core.

**Entregable:** un local de prueba conecta Google, crea calendarios y los
desconecta/reconecta.

**Aceptación:** un tenant no puede leer ni escribir calendarios de otro; los
tokens no aparecen en logs ni en texto plano persistido; pruebas con respuestas
falsas cubren éxito, timeout, revocación y error; verificación manual con cuenta
de prueba separada confirma el flujo OAuth.

### Fase 5 — WhatsApp Business: webhook, bandeja y enrutamiento

**Objetivo:** recibir y responder mensajes de un número central, asociándolos
con seguridad al local correcto.

**Trabajo:**

- Configurar activos de Meta y número de prueba, callback HTTPS, desafío y
  verificación de firma del cuerpo original.
- Usar el número/ID/token de prueba ya entregados solo en el entorno de
  pruebas y únicamente para verificaciones manuales autorizadas; no cargar
  credenciales reales de clientes ni convertirlos en configuración de
  producción.
- Normalizar texto, `wa_id`, IDs de mensajes, botones/listas y estados de
  entrega al contrato de Fase 2.
- Resolver el local desde el enlace prellenado; para entrada libre, buscar por
  nombre/ciudad y confirmar homónimos. No elegir por aproximación silenciosa.
- Guardar inbox/outbox idempotentes, aceptar reintentos y responder al webhook
  antes del trabajo largo; recuperar el trabajo de forma durable.
- Enviar mensajes mediante la API Graph oficial con errores/reintentos
  explícitos y límites adecuados. Documentar la entrega saliente como al menos
  una vez si Meta no ofrece idempotencia para esa operación; no prometer
  “exactamente una vez” para efectos externos.

**Tecnología candidata:** `fetch` y Web Crypto para firma; sin SDK de Meta al
inicio; persistencia D1 y mecanismos durables validados en Fase 1.

**Entregable:** número de prueba puede recibir un mensaje, asociarlo a un local
de prueba y contestar una respuesta controlada.

**Aceptación:** firmas incorrectas se rechazan; un evento duplicado no repite
el efecto de negocio ni crea otra reserva; local inválido/inactivo no se enruta;
dos locales concurrentes permanecen aislados; desconexión/reintento no pierde
el trabajo. Si una respuesta puede repetirse por un fallo después del envío y
antes del acuse local, esa limitación queda probada/documentada. Las pruebas
automatizadas no llaman a Meta.

### Fase 6 — Agenda multi-tenant y flujos del MVP

**Objetivo:** habilitar consultas, reservas y cancelaciones correctas a través
del motor actual.

**Trabajo:**

- Pasar el tenant/configuración resueltos a los flujos existentes sin crear un
  fork del motor local.
- Implementar consulta de servicios/precios/disponibilidad; selección de
  trabajador, fecha y hora; confirmación explícita; cancelación.
- Tratar Google Calendar como fuente de verdad y revalidar el espacio antes de
  crear. Guardar referencias mínimas e idempotentes.
- Aplicar el máximo global de tres citas creadas por contacto y día, contando
  entre locales, atómicamente y sin devolver cupo al cancelar.
- Manejar ausencia de teléfono de contacto, timezone Colombia y errores de
  Calendar sin completar datos por suposición ni informar éxito falso.

**Tecnología/método:** reutilizar reglas `src/core/booking/` y
`src/core/conversation/`; proveedores en adaptadores; repositorio de cupos con
operación atómica/índice único o transacción equivalente validada para D1.

**Entregable:** un cliente de prueba completa de principio a fin una consulta,
reserva confirmada y cancelación sobre calendarios de prueba.

**Aceptación:** casos UC-05…UC-10 y UC-12…UC-13 cubiertos; una reserva solo se
confirma después de Calendar; reintentos no duplican evento ni cupo; cuarta
cita diaria se rechaza incluso entre locales; ninguna prueba permite usar
calendario/configuración de otro tenant; tests Local siguen pasando.

### Fase 7 — Expiración, recuperación y experiencia de conversación

**Objetivo:** hacer confiable y entendible el flujo incluso ante abandono,
reinicios, mensajes inesperados o falta de componentes interactivos.

**Trabajo:**

- Implementar expiración durable a los diez minutos desde el último mensaje del
  bot, renovación en cada turno, cierre del borrador y botón de reanudación con
  payload no sensible del local.
- Añadir manejo de bandeja fallida, reintentos acotados, cuarentena/alertas y
  recuperación del outbox; especificar entrega al menos una vez.
- Diseñar primero la entrada desde enlace con mensaje del cliente y guiar las
  selecciones con botones/listas interactivos cuando sean compatibles;
  investigar WhatsApp Flows como opción de experiencia, no como requisito.
  Mantener texto como experiencia completa de respaldo.
- Mantener mensajes breves y accesibles, explicar campos no entendidos y
  preservar datos válidos al pedir aclaración.

**Tecnología:** Workflow durable o D1 + Cron según resultado de Fase 1; nunca
`setTimeout` en memoria como única fuente de expiración.

**Entregable:** conversación de prueba sobrevive a reinicio, vence, se reanuda
y permite continuar por texto si no hay Flow.

**Aceptación:** expiración y reanudación comprobadas con reloj controlado y
prueba de reinicio; respuestas fallidas no bloquean toda la cola; no se pierde
ni duplica una reserva; el cliente puede completar los casos esenciales sin
Flow.

### Fase 8 — Piloto, seguridad operativa y lanzamiento

**Objetivo:** abrir el producto gradualmente y con soporte, datos y costos
controlados.

**Trabajo:**

- Verificar aislamiento, permisos, amenazas principales, secretos, logs sin
  PII, rate limits, recuperación y borrado en staging.
- Preparar backups/restauración, alertas, panel operativo, runbook, soporte,
  revocación de cuentas y plan de rollback.
- Publicar/verificar OAuth de producción, dominio HTTPS y páginas de privacidad
  y términos; confirmar habilitación/condiciones de Meta y tarifas para Colombia.
- Ejecutar piloto limitado con propietarios que acepten participar; obtener
  consentimiento, revisar fallos y medir costo de Meta, Google, Workers y D1.
- Definir umbrales de éxito antes del piloto (por ejemplo, onboarding completado,
  reservas correctas, duplicados, fallos y costo por cita); no inventar números
  objetivo sin aprobación.

**Entregable:** piloto controlado con manual de operación, revisión de
incidentes y recomendación documentada de continuar, corregir o detener.

**Aceptación:** Product Owner aprueba los umbrales; pruebas funcionales y de
aislamiento pasan; rollback y restauración están demostrados; cualquier
integración manual se registra como tal; no quedan secretos ni datos reales en
el repositorio.

### Restricciones específicas de cada fase

| Fase | Restricciones y límites |
|---|---|
| **0 — Baseline y reglas** | No limpiar ni sobrescribir cambios previos del árbol de trabajo. Registrar fallos existentes antes de tocar código; no introducir dependencias ni hacer refactor por estilo. |
| **1 — Prueba Cloudflare** | Solo entornos y cuentas de prueba autorizados. Meta: tratar el ID como configuración y el token como secreto; usar variables locales ignoradas o el almacén de secretos del Worker, sin imprimirlos. No usar datos de clientes ni cambiar producción. Si el token se expone, revocarlo/rotarlo antes de seguir. Las pruebas automáticas usan mocks/fixtures. |
| **2 — Límites y contexto** | No cambiar el comportamiento observable del runtime local. No mover/renombrar masivamente `src/`; el conector local permanece aislado y el núcleo no importa SDKs o bindings de infraestructura. |
| **3 — Portal y tenants** | El login del portal y el OAuth de Calendar son decisiones/credenciales distintas. Toda lectura y escritura se autoriza en servidor por tenant; no confiar en ocultar vistas o botones en el frontend. |
| **4 — Google Calendar** | Scope mínimo y consentimiento claro; jamás persistir refresh tokens en texto plano ni registrarlos. Un error/revocación de Calendar bloquea la confirmación, no genera un resultado exitoso de respaldo. |
| **5 — WhatsApp Business** | Implementar el adaptador de Business API separado del de WhatsApp Web. El número/ID/token entregados son de prueba y no equivalen a credenciales de producción. No prometer entrega exactamente una vez si el proveedor no la garantiza; automatizaciones no llaman a Meta. |
| **6 — Flujos de cita** | Calendar sigue siendo la fuente de verdad; revalidar antes de reservar. El límite global de tres debe ser atómico. No cambiar las reglas Local sin regresiones ni completar datos ambiguos por suposición. |
| **7 — Expiración y UX** | No usar temporizadores en memoria como única persistencia. Preferir que el cliente inicie la conversación; no hacer proactividad innecesaria. Texto es el camino completo de respaldo; botones/listas y WhatsApp Flows se validan por accesibilidad y compatibilidad, y Flows no es requisito para lanzar. Respetar la entrega saliente al menos una vez si no puede garantizarse exactamente una vez. |
| **8 — Piloto** | No abrir a usuarios externos hasta completar los gates de OAuth, Meta, privacidad, seguridad y operación. No incluir reprogramación, avisos directos a trabajadores ni números propios de negocio en este MVP. El aviso por WhatsApp al propietario tras una cita sí forma parte del alcance. |

## 8. Sitio web: propuesta de estructura y diseño

El cliente agenda por WhatsApp; el portal está dirigido al propietario y no
reemplaza el chat por un formulario web de reservas.

### Sitio público

- El sitio existente es el de **iQFeeDex**; su URL actual aún conserva el
  subdominio heredado `https://iq-devtech.iqdevtech.workers.dev/`. Su inicio ya
  presenta Seresta como producto, con una descripción de Seresta Local en
  validación y Business como propuesta futura.
- El código fuente compartido es
  [`JohanGar-Dev/iQ-DevTech`](https://github.com/JohanGar-Dev/iQ-DevTech), un
  repositorio distinto del motor local. La raíz visible contiene archivos
  estáticos y no muestra un `package.json`; confirmar su flujo de despliegue
  antes de integrarle cambios.
- El estilo visible es limpio y editorial, con fondo claro, azul/navy y CTA
  amarillo. Se acordó presentar Seresta como producto avalado por iQFeeDex,
  con identidad propia pero relacionada. El creador del sitio confirma que
  puede modificarlo; se podrá mejorar la página pública para explicar Seresta.
- **Inicio:** explicación breve de Seresta, beneficio para el local, cómo
  funciona el intermediario y CTA principal “Registrar mi local”.
- **Producto Seresta:** explicar las modalidades Local e Intermediario como
  productos separados. La modalidad de números propios queda como futura y no
  debe presentarse como disponible.
- **Cómo funciona:** registro del propietario, autorización del calendario,
  enlace que comparte con clientes y agenda en los calendarios de trabajadores.
- **Planes:** precio por trabajador y límites, cuando se decidan; no publicar
  valores antes de calcularlos.
- **Acceso/registro**, centro de ayuda/contacto, términos y privacidad.

### Portal del propietario

1. **Registro y cuenta:** datos de acceso y verificación del propietario.
2. **Datos del local:** nombre, ciudad, dirección/contacto y zona horaria.
3. **Trabajadores:** alta/baja, nombre, calendario y horario semanal individual.
4. **Servicios:** catálogo común con duración/precio y selección de qué
   trabajadores ofrecen cada servicio.
5. **Google Calendar:** autorización, creación de calendarios y estados claros
   (conectado, falta permiso, reconectar, error).
6. **Revisión:** confirmar información, horarios, servicios y calendario antes
   de activar el enlace.
7. **Compartir WhatsApp:** enlace `wa.me`, botón de copiar y QR descargable con
   el identificador de enrutamiento del local.
8. **Resumen y ajustes:** estado de conexión, datos del local, agenda por
   trabajador, enlace para clientes, cuenta y plan.

### Criterios visuales

- Diseño primero para móvil; los propietarios probablemente configuran desde
  un teléfono, aunque el calendario se consulta también en escritorio.
- Apariencia cálida y profesional para barberías/peluquerías, todavía sin
  fijar colores, tipografía o identidad gráfica definitivos.
- Asistente por pasos con progreso visible, campos grandes, instrucciones
  concretas y opción de volver sin perder lo guardado.
- Usar estados y texto además del color; mensajes entendibles para permisos,
  errores de Calendar y datos incompletos.
- Explicar qué permiso de Google se solicita antes de OAuth. No pedir ni guardar
  contraseñas de Google.
- No mostrar una cita como creada hasta tener confirmación del Calendar.

El acuerdo es presentar y ofrecer Seresta dentro del ecosistema iQFeeDex, con
posibilidad de convertir el sitio en una **plataforma multiproducto**. Esto no
obliga a acoplar el portal autenticado al código o al despliegue del marketing.
La recomendación de arquitectura es mantener una aplicación del portal
separada en el monorepo `FelipeGar17/Seresta`, compartiendo el núcleo con el
runtime local mediante límites explícitos, y publicarla bajo el dominio de
iQFeeDex con una ruta o subdominio propio. Así el cliente percibe un mismo
ecosistema, mientras que autenticación, permisos, despliegues y reversión del
portal permanecen aislados.

Se definió la arquitectura de dominios definitiva bajo `iqfeedex.bond`:

| Dirección | Contenido |
|---|---|
| `iqfeedex.bond` | Empresa, servicios de desarrollo, portafolio y contacto. |
| `seresta.iqfeedex.bond` | Presentación comercial de SERESTA, características, planes y demostración. |
| `app.seresta.iqfeedex.bond` | Inicio de sesión y panel de administración de los negocios. |
| `api.seresta.iqfeedex.bond` | API backend y webhook de WhatsApp Business (Meta). |

La idea de largo plazo se puede describir como un **portal multiproducto de
iQFeeDex**, con Seresta como uno de sus productos. El backend debe autenticar y
autorizar cada operación; ocultar vistas en el frontend no protege los datos.
Resta configurar el DNS, SSL y enrutamiento de estos dominios/subdominios en
Cloudflare (saliendo de `workers.dev`) y verificar el dominio en Google Cloud
para OAuth en producción.

La URL heredada termina en `workers.dev` y conserva `iqdevtech` como
subdominio de cuenta. Antes de publicar registro/OAuth para propietarios se
debe completar la configuración de los dominios reales en Cloudflare, habilitar
HTTPS y verificar el dominio en Google. Google requiere que la página pública y
las políticas de privacidad/términos para una aplicación OAuth externa de
producción estén en dominios verificados que controle el producto.

## 9. Casos de uso del MVP

| ID | Actor y objetivo | Flujo principal | Resultado y casos alternativos |
|---|---|---|---|
| **UC-01** | Propietario registra un local | Completa datos, trabajadores, horarios, servicios y elegibilidad de servicios por trabajador. | El local queda en estado de configuración; errores de validación indican el campo y cómo corregirlo. |
| **UC-02** | Propietario conecta Google | Autoriza su cuenta; Seresta crea un Calendar por trabajador y guarda sus IDs. | El local solo se activa si Calendar queda accesible; revocación/expiración cambia el estado y bloquea confirmaciones falsas. |
| **UC-03** | Propietario comparte el acceso | Revisa que se creó un calendario por trabajador y decide en Google los permisos para trabajadores o secretaria. | Cada persona obtiene solo el acceso que configuró el propietario. |
| **UC-04** | Propietario comparte el enlace Seresta | Copia el enlace prellenado o descarga un QR. | El enlace abre el número central y conserva la identificación del local. |
| **UC-05** | Cliente nuevo llega desde el enlace | Escribe a Seresta; el webhook resuelve el local y se inicia la conversación. | No se pide el ID de forma innecesaria; un ID inválido/inactivo no puede seleccionar otro negocio por aproximación silenciosa. |
| **UC-06** | Cliente nuevo no tiene el enlace | Busca por nombre; si hay homónimos, da ciudad y confirma el resultado. | Seresta no inicia una reserva hasta que el cliente confirme el local. |
| **UC-07** | Cliente que ya reservó vuelve | Seresta pregunta si quiere el último local confirmado; el cliente continúa o busca otro. | Solo se reemplaza el último local recordado después de confirmar una reserva en el nuevo local. |
| **UC-08** | Cliente agenda con un trabajador | Elige servicio/trabajador, indica fecha y elige o escribe horario; el bot valida Calendar y pide confirmación final. | Al confirmar se inserta un único evento en el Calendar correcto. Si el horario cambió, no se confirma y se ofrecen opciones actualizadas. |
| **UC-09** | Cliente consulta sin reservar | Pregunta por horarios, servicios o precios. | La consulta no crea evento ni consume el límite de tres citas. |
| **UC-10** | Cliente cancela una cita | Seresta identifica las citas futuras confirmadas del cliente, pide elegir y confirma la cancelación. | Se elimina el evento correspondiente; no hay límite diario de cancelaciones acordado. |
| **UC-11** | Cliente abandona una reserva | Sin confirmación durante diez minutos desde el último mensaje del bot, el flujo se cierra y se libera el borrador. | Se envía despedida con botón que reanuda en ese local; no se deja un evento provisional en Calendar. |
| **UC-12** | Cliente llega al límite global | Intenta crear una cuarta cita en el mismo día desde cualquier local. | Se explica el límite; cancelar una cita no repone el cupo. Solo cuenta una creación exitosa en Calendar. |
| **UC-13** | Webhook duplica o reintenta un mensaje | Meta vuelve a entregar el mismo ID externo o el backend se reinicia. | No duplica efectos de negocio, reserva ni cupo. La entrega de una respuesta puede repetirse si el envío externo tuvo éxito pero falló el acuse local; documentar y mitigar esa entrega al menos una vez. |
| **UC-14** | Cliente pide borrar datos de Seresta | Seresta elimina su asociación/perfil seudonimizado según la política acordada. | No se elimina automáticamente un evento del Calendar del propietario; se informa este límite. La retención del contador antiabuso queda pendiente. |

### Criterios de aceptación para el piloto

- Una conversación queda siempre enlazada a un solo local y cada Calendar/evento
  pertenece al local y trabajador seleccionados.
- No se crea una reserva en Calendar antes de la confirmación del cliente; no
  se promete éxito si Calendar no confirmó la escritura.
- La tercera cita diaria se permite y la cuarta se bloquea por identidad de
  WhatsApp global, incluso si es en otro local; una cancelación no libera el
  cupo.
- Un mensaje repetido o un reinicio no genera una segunda cita.
- El cierre y el botón de reanudación siguen funcionando después de reiniciar
  el backend.
- Si Flows/botones no están disponibles, el cliente puede completar el flujo
  por texto.
- El producto local continúa funcionando con su configuración y conector
  existentes, sin pedir el ID de un local del intermediario.

## 10. Pendientes para la próxima sesión

### Punto de partida inmediato — 13 de noviembre de 2026

- **Replanteamiento de WhatsApp:** continuar primero con el diseño y los
  prototipos de experiencia, sin implementar aún el adaptador de producción.
  El número dedicado está vinculado y el panel indica que está suscrito a
  webhooks; esto no confirma que un callback de Seresta reciba eventos ni que
  los permisos y el envío estén validados.
- Se revisó la documentación oficial del [WhatsApp Business Tools MCP](https://developers.facebook.com/documentation/mcp/whatsapp-business-tools-mcp)
  y de [conexión de clientes MCP](https://developers.facebook.com/documentation/mcp/connect-an-mcp-client):
  está en beta, actúa sobre los activos seleccionados del usuario y solicita
  `business_management`, `whatsapp_business_management` y
  `whatsapp_business_messaging` (incluye capacidades de escritura/envío). La
  lista oficial actual de clientes compatibles no incluye Copilot en VS Code,
  por lo que este agente no tiene aquí una conexión MCP de Meta disponible.
  La lista publicada de herramientas incluye descubrimiento, números,
  plantillas, webhooks y envío, pero no herramientas para diseñar/administrar
  Flows. No añadir el MCP a la app de Seresta ni confundirlo con su integración
  de runtime. Para conectarlo habría que usar un cliente compatible, revisar el
  consentimiento OAuth y limitar cualquier prueba a lectura hasta contar con
  autorización expresa para escrituras o envíos.
- La documentación oficial confirma que un Flow puede abrirse mediante CTA en
  una conversación iniciada por el usuario. La disponibilidad dinámica exige
  un endpoint; la reserva debe usar el servicio común, consultar Calendar y
  las reservas locales, y revalidar el horario al enviar. Evaluar primero un
  prototipo: menú breve con botones/lista; al elegir Agendar, un único mensaje
  con CTA del Flow y alternativa explícita por texto. Mantener consulta y
  cancelación por texto con controles puntuales en la primera versión. El
  carrusel queda fuera del camino principal salvo que el contenido visual
  ayude de forma demostrable.
- Revisar la skill de Meta en
  [.github/skills/meta-whatsapp-business/SKILL.md](./.github/skills/meta-whatsapp-business/SKILL.md)
  y su guía de
  [Flows para citas](./.github/skills/meta-whatsapp-business/references/flows-for-appointments.md).
- Antes de implementar, acordar qué prototipo validar y cómo hacerlo con
  activos de prueba/sintéticos. Mantener la conversación por texto como ruta
  completa y no duplicar reglas de reserva dentro de un Flow.
- Tras crear una cita, el MVP enviará confirmación al cliente y aviso al
  propietario. El cálculo preliminar del usuario estima cerca de COP 2.000
  mensuales por barbero con 20–22 citas diarias y un mensaje facturable por
  cita; usarlo solo como escenario de planificación hasta medir categorías,
  entregas y operación real. Diseñar planes con límites por cantidad de
  barberos, pero dejar precios, niveles y costos incluidos pendientes.
- El propietario recibirá por WhatsApp un aviso cuando se cree una cita; esta
  decisión actualiza el alcance anterior que dejaba Calendar como único aviso.
  Al diseñar el envío, validar el número y consentimiento del propietario,
  ventana de atención/plantilla y reintentos sin duplicar la reserva.
- Evaluar un comando iniciado por el propietario (por ejemplo, `/resumen`)
  para consultar agenda de hoy o citas del día anterior. Definir dónde
  presentarlo, cómo verificar identidad/rol y local, qué datos mínimos incluir
  y cómo tratar privacidad y costos. No mezclar datos de propietarios con el
  flujo de clientes ni convertir el resumen en un mensaje proactivo.
- Trabajar únicamente en **Seresta Intermediario**. Otro agente está
  desarrollando Electron y el runtime de Seresta Local en el mismo árbol;
  revisar `git status --short` y no sobrescribir ni revertir sus cambios.
- La Fase 1 sigue abierta. El spike de expiración/outbox usa solo datos
  sintéticos en D1 y no envía despedidas. Además de las pruebas previas de
  vencimiento, renovación, reinicio e IDs duplicados, el 13/nov se agregó la
  reclamación atómica de despedidas con token/lease: solo un trabajador puede
  reclamar una fila; los resultados concurrentes solo se asientan una vez; un
  lease vencido se marca `uncertain` y no se reintenta a ciegas.
- La migración aditiva
  `0006_farewell_delivery_claims.sql` reconstruye el outbox preservando filas y
  agrega restricciones coherentes para claims; se aplicó únicamente a D1 local.
  La prueba de Worker local terminó con resultado sintético `submitted` y sus
  filas se eliminaron (cero filas de prueba restantes). No se conectó Meta ni
  Google y no se desplegó el Worker.
- Validación 13/nov: los cinco archivos de prueba de Cloudflare pasaron
  (18/18); el tipo-check explícito del spike pasó; Wrangler dry-run produjo un
  bundle de 16.85 KiB (3.71 KiB gzip); `npm test -- --maxWorkers=4` pasó
  887/887 y `npm run build` pasó. La ejecución sin límite de workers tuvo un
  timeout aislado en un test del coordinador (886/887); el archivo pasó al
  ejecutarse solo (84/84), y la suite completa pasó al limitar workers.
- Precisión histórica del webhook: el spike local en
  `spikes/cloudflare-viability/src/index.ts` responde el desafío GET, valida
  `X-Hub-Signature-256` en POST y persiste IDs de mensajes con deduplicación.
  El 13/nov la prueba solo local cubrió eventos de estado, que en ese momento
  se aceptaban sin persistir ni reconciliar. El Worker de staging se desplegó
  posteriormente y Meta verificó su callback.
- **Preparación local, 13/nov:** el callback limita POST a 5 MiB, rechazando
  cuerpos sobredimensionados antes de parsear, y el Worker tiene limpieza
  diaria de IDs con retención de ocho días (una jornada de margen sobre los
  reintentos documentados por Meta). Pruebas focalizadas: 7/7; `npm run build`
  pasó; Wrangler dry-run: 6.01 KiB (2.15 KiB gzip). No se desplegó ni se creó
  D1 remota. El límite de 5 MiB debe contrastarse con el tamaño observado en
  eventos de prueba de Meta antes de producción.
- Se preparó `wrangler.webhook-staging.jsonc` con nombre y D1 separados,
  solo la ruta `/webhook` y una carpeta de migraciones con la tabla de IDs.
  El D1 local aislado
  aplicó una migración. Runtime smoke test: desafío inválido respondió 403 y
  `/state`/`/schedule` respondieron 404. Dry-run: 6.04 KiB (2.17 KiB gzip);
  pruebas del webhook 7/7 y build pasaron. No se crearon recursos remotos ni
  se configuró el panel de Meta. Para desplegar hace falta autorización
  explícita y configurar los secretos desde Cloudflare sin compartirlos por chat.
- El propietario creó la D1 remota y proporcionó su ID; ya está enlazada en la
  configuración de staging. El 13/nov se aplicó con autorización la migración
  remota `0001_webhook_messages.sql`: creó la tabla vacía de deduplicación y
  registró la migración; no importó mensajes ni datos locales/de prueba. El
  primer intento se detuvo antes de autenticarse. El propietario desplegó el
  Worker de staging en
  `https://seresta-webhook-staging.iqdevtech.workers.dev` (subdominio heredado
  de la cuenta Cloudflare; no refleja el nombre actual de marca).
  Verificación pública con token inválido: `/webhook` respondió 403 y las rutas
  sintéticas `/state` y `/schedule` respondieron 404. Meta aún no está
  conectado al motor; la suscripción al campo `messages` fue confirmada.
  mTLS quedó desactivado. El método de pago ya fue añadido, pero falta la
  plantilla `hello_world` para la prueba de envío; no se ha enviado ningún
  mensaje real.
- **Prueba Meta, 17/nov:** el panel reportó exitosa la prueba del campo
  `messages` v27.0; el payload compartido fue una notificación sintética de
  estado `delivered`, sin mensajes entrantes. El endpoint la acepta, cuenta el
  estado y no persiste PII ni reconciliación.
- **Parser local, 17/nov:** el webhook ahora normaliza mensajes de texto en
  memoria, usando `from_user_id` como identificador preferido y `from` como
  fallback; también cuenta estados, tipos no soportados y mensajes inválidos.
  D1 conserva solo ID/fecha de mensajes entrantes; el cuerpo/contacto real no
  se guarda y el handler desplegado no los pasa al motor. Pruebas focalizadas:
  9/9; suite completa:
  901/901; build y Wrangler dry-run (8.31 KiB, 2.64 KiB gzip) pasan.
  `git diff --check` pasó. No se desplegó este cambio.
- **Contrato hacia el núcleo, 17/nov:** el adaptador convierte el mensaje de
  texto sintético al `IncomingConversationMessage` provider-neutral y una
  prueba lo entrega a `ConversationCoordinator` con configuración validada y
  `MemoryConversationStore`. No usa la composición Local ni persistencia real.
  El negocio se entrega explícitamente; el resolver de local aún no está
  conectado al Worker ni a la composición/procesador de Intermediario.
- **Prototipo del resolver, 17/nov:** `business-resolver.ts` resuelve fixtures
  por código público o nombre exacto; pide aclaración si código y nombre se
  contradicen, requiere confirmación tras desambiguar por ciudad y propone el
  último local solo si el recuerdo no ha vencido. El código de enrutamiento se
  elimina antes de entregar el texto al coordinador. El helper define 30 días
  desde una cita confirmada. Las pruebas sintéticas también recorren código →
  adaptador → coordinador; cubren códigos duplicados/inactivos, selecciones
  contradictorias y recuerdos vencidos. No usa contactos reales, Meta ni Calendar.
- **Memoria del último local, 17/nov:** `D1LastBusinessStore` usa una clave HMAC
  versionada del remitente, con mínimo 32 bytes de secreto; la base no recibe
  el ID original. Guarda solo clave, `businessId` y fechas, ignora registros
  vencidos al leer y ofrece purga explícita. La migración `0002` se aplicó y se
  verificó en D1 **local**; no se aplicó remotamente, el Worker no llama al
  repositorio y no existen filas de clientes.
- **Procesador sintético, 17/nov:** `intermediary-processor.ts` resuelve el
  negocio antes del núcleo; las selecciones ambiguas o el último local
  recordado no se envían automáticamente al coordinador. Una prueba recorre
  código de local → adaptador → coordinador → calendario en memoria y guarda
  el último local únicamente cuando el coordinador devuelve
  `awaiting-acknowledgment` tras crear la cita. Las salidas de selección siguen
  siendo estructuradas; aún no existe UX de confirmación/selección ni envío.
  Una fixture parseada desde el payload del webhook también llega al
  coordinador con el código retirado del texto. 28 pruebas focalizadas pasan;
  build pasa.
- **Política de pruebas vigente:** usar solo datos sintéticos; no guardar texto
  ni identificadores de contacto reales en D1. La memoria del local y el estado
  de selección usan claves HMAC seudonimizadas. El directorio local puede
  contener únicamente configuración sintética durante este spike. Cualquier
  migración remota, despliegue o integración real requiere autorización
  explícita.
- **Siguiente en Fase 1:** el directorio durable y las respuestas sintéticas
  para ciudad/confirmación se implementaron el 7/dic; ver el registro de
  avance. La integración con el Worker desplegado sigue pendiente. Acordar qué
  prototipo UX validar antes de añadir botones/Flows o envío real.
- La prueba manual OAuth de Google ya terminó con éxito el 11/nov: calendario
  temporal creado/leído/eliminado, refresh validado/revocado y ningún token
  persistido. No repetirla ni usar Google real en validaciones automáticas.
- **Estado Meta/nombre:** el portafolio comercial y la aplicación se crearon
  originalmente bajo `iQDevTech`; el usuario cambió el nombre del portafolio a
  `iQFeeDex` el 11/nov. La empresa `DevTech` ya existe en Colombia y motivó la
  búsqueda de otro nombre. El usuario aún no tiene una sociedad registrada y
  está tramitando el RUT como persona natural. Meta aprobó la verificación del
  negocio el 12/nov; el usuario vinculó el número dedicado el mismo día y el
  panel indica una suscripción a webhooks, aún sin prueba de recepción o envío.
  No usar identidad ni documentos de terceros ni declarar una sociedad inexistente;
  comprobar disponibilidad de razón social/marca antes de formalizar un nombre
  similar.
- Mientras se configura el número, seguir con pruebas locales/sintéticas. No
  usar clientes reales ni credenciales productivas sin autorización explícita;
  no hace falta otra prueba manual por ahora.
- El 10/nov el agente ejecutó accidentalmente `npm run dev -- --help` desde la
  raíz: inició el runtime local y el log indicó conexión a Google Calendar.
  Se detuvo al detectarlo; no se solicitó crear ni cancelar citas. No repetir
  el comando ni iniciar integraciones reales durante la validación automática.
- Antes de editar mañana, revisar el estado del árbol; hay cambios de
  Seresta Local/Electron en paralelo y no deben revertirse ni sobrescribirse.

### Registro de avance — 7 de diciembre de 2026

- Se agregó la migración `0003_business_directory_and_selection.sql` para un
  directorio D1 de locales y un estado temporal de selección por cliente. Se
  aplicó exclusivamente al D1 **local** con Wrangler; no se modificó la D1
  remota ni se desplegó el Worker.
- `D1BusinessDirectoryStore` lista locales activos y persiste configuración
  mediante un codec inyectado. La prueba usa solo configuraciones sintéticas;
  la composición del Worker aún no proporciona ese codec ni conecta el store.
- El procesador sintético ahora pregunta la ciudad cuando hay nombres
  repetidos, exige confirmación explícita antes de asociar el flujo y conserva
  el local confirmado por diez minutos para enrutar el siguiente mensaje al
  núcleo. El estado guarda solo la clave HMAC y los IDs de locales; no almacena
  el mensaje ni el identificador original del remitente. Si ciudad y nombre no
  bastan para distinguir locales, pide usar el enlace específico.
- Pruebas focalizadas del spike: 23/23; `npm run build` pasó. La suite completa
  resultó en 937/938: falló una expectativa de texto en
  `coordinator-entry-experience.test.ts`, que no coincide con la respuesta
  actual modificada en el árbol compartido; no se alteraron esos archivos.
  `git diff --check` pasó con avisos de conversión LF/CRLF en cambios ajenos.
- No se usaron Meta, WhatsApp ni Google. El Worker de staging sigue sin
  resolver locales, ejecutar el coordinador o enviar respuestas. La Fase 1
  continúa abierta.
- **Pipeline sintético local:** `runSyntheticWebhookPipeline` conecta el parser
  de payloads con el procesador, genera la clave HMAC y captura respuestas en
  memoria. La prueba atraviesa selección ambigua → ciudad → confirmación →
  enrutamiento al coordinador con estado de selección en D1 local; no llama al
  endpoint HTTP, no verifica firma ni deduplica IDs, y no envía mensajes.
  Validación de esta integración: 4/4 pruebas focalizadas y build pasan. Sigue
  sin estar conectada al Worker de staging.

### Seguimiento de Fase 0 — 8 de diciembre de 2026

La Fase 0 todavía no se considera cerrada. La revisión del plan identificó
estos pendientes de aceptación:

1. Actualizar la línea base del árbol actual con `npm test`,
   `npm run build` y `git diff --check`, registrando resultados y separando
   fallos previos. La cifra de 824 pruebas es histórica; la última suite
   completa registrada fue 937/938. Las 4/4 pruebas focalizadas y el build
   recientes no sustituyen esta comprobación completa.
2. Trazar UC-01…UC-14 como historias con criterios de aceptación y vincular
   cada criterio al método de verificación correspondiente (prueba automática,
   contrato, integración o manual). El plan contiene casos y criterios, pero
   falta dejar explícita esta matriz.
3. Organizar las decisiones como `decidido / por resolver / gate de piloto` y
   asignar cada pendiente a una fase o diferirlo expresamente. No hace falta
   resolver ahora todas las políticas que solo bloquean fases posteriores.
4. Obtener la aceptación del Product Owner sobre el orden del backlog.

No se requiere conectar el Worker ni realizar pruebas con Meta o Google para
cerrar la Fase 0; esas comprobaciones corresponden a la Fase 1. Próximo paso:
actualizar la línea base y luego completar la trazabilidad y la matriz para
revisión del Product Owner. Esta sesión no ejecutó la suite completa ni cambió
la integración del Worker.

### Coordinación y prevenciones (orquestador)

- **Contrato multi-barbero ya avanzado en núcleo y config:** el agente del
  Núcleo priorizará cerrar la auditoría end-to-end de `barberId` (y
  `src/config/load-config.ts` ya soporta `serviceIds`, `businessHours` y
  `closures` por barbero). Al iniciar la Fase 2 (límites multi-local),
  reutilizar ese contrato sin duplicarlo.
- **Árbol compartido y pruebas:** no tocar `src/core/`, `src/desktop/`,
  `src/runtime/` ni `docs/PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md`; revisar
  `git status --short` antes de editar. Ante el timeout intermitente conocido de
  `coordinator.test.ts`, validar con `npx vitest run --maxWorkers=4`.
- **Fronteras verificadas (Etapa 1 / Etapa 2):** la matriz de propiedad por
  agente está en `AGENTS.md` y las fronteras de importación se validan
  automáticamente con `tests/architecture/module-boundaries.test.ts` en
  `npm test`. Como paso previo al inicio de la **Fase 2** (tras un commit
  estable del árbol), se evaluará/ejecutará la **Etapa 2**: separación física
  en monorepo (`packages/core/` puro sin los 5 adaptadores SQLite, `apps/local/`
  y `apps/intermediario/`).
- **Límites de Fase 1 vigentes:** mantener pruebas estrictamente sintéticas sin
  PII ni texto real en D1 hasta acordar la política de bandeja durable; toda
  migración o despliegue remoto requiere autorización explícita.
- **Política de baja/eliminación de trabajador y calendario (aprobada por el PO):**
  nunca eliminar un calendario de Google de forma automática. Al **desactivar
  (archivar)** un trabajador, conservar su calendario, eventos y referencia
  para mantener cancelaciones vigentes e historial (opcionalmente ofrecer revocar
  su permiso compartido ACL si aplica). Para **eliminar permanentemente**,
  exigir primero resolver citas futuras confirmadas y, si no quedan, presentar
  una opción explícita **desmarcada por defecto** para que el dueño decida si
  conserva el calendario (recomendado) o lo elimina definitivamente en Google
  Calendar con advertencia de irreversibilidad; preservar referencias
  históricas sin cascadas destructivas.

### Decisiones y dependencias pendientes

1. **Despliegue:** Cloudflare queda elegido para la primera prueba técnica; aún
   falta validar Pages vs Worker Static Assets, Workers, D1 y Workflows/Cron, así
   como compatibilidad, límites y costo antes de elegir producción. Node.js
   administrado queda como alternativa. La web actual es
   `https://iq-devtech.iqdevtech.workers.dev/` (URL heredada); su repositorio es
   `JohanGar-Dev/IQ-DevTech`, estático en la raíz y modificable por el usuario;
   falta confirmar el pipeline y el enrutamiento del subdominio del portal.
2. **OAuth:** el usuario informó que el proyecto está en producción, con
   límite de 100 usuarios y cuota indicada de un millón de acciones diarias;
   los detalles de esos límites y el estado de verificación no se han
   confirmado. Comprobarlos y planear la operación sostenida de refresh tokens.
   Respecto a scopes (verificado con documentación oficial de Google Calendar):
   `https://www.googleapis.com/auth/calendar.app.created` cubre CRUD de
   calendarios secundarios creados por la app y sus eventos, pero **no** cubre
   `acl.insert` (compartir automáticamente por email). Si Intermediario
   necesita compartir calendarios automáticamente por ACL al dar de alta
   barberos (política aprobada por el PO), usar `calendar.app.created` +
   `calendar.acls` (si solo gestiona calendarios creados por Seresta) o
   `https://www.googleapis.com/auth/calendar` (si también debe listar/vincular
   calendarios preexistentes), contemplando la verificación OAuth
   correspondiente. La guía oficial de
   [audiencia y estado de publicación OAuth](https://support.google.com/cloud/answer/15549945?hl=en)
   explica el límite de test users y la expiración en Testing.
3. **Cuotas de Google:** la guía oficial de [cuotas de Calendar API](https://developers.google.com/workspace/calendar/api/guides/quota)
   describe cuotas por proyecto y usuario. Desde mayo de 2026, la documentación
   muestra límites por minuto y un umbral diario de facturación por proyecto;
   se debe revisar el proyecto concreto y las condiciones vigentes antes de
   prometer que el costo es cero. El dato de “100 cuentas” no debe usarse como
   límite gratuito de calendarios: puede confundirse con usuarios de prueba
   OAuth.
4. **Meta — precios:** el modelo vigente cobra por cada mensaje de empresa
   entregado, según categoría y mercado del número receptor, no por una
   conversación de 24 horas. La tarifa oficial COP vigente desde el 1/oct/2026
   lista utilidad en **COP 2,9455** por mensaje y marketing en **COP 46,0227**;
   el nivel gratuito de 1.000 mensajes mensuales cubre únicamente mensajes de
   servicio por número de WhatsApp Business; para el Intermediario sería un
   fondo compartido del número central de Seresta, no un cupo por local. No
   aplica a plantillas de utilidad iniciadas por Seresta. Una notificación diaria
   al propietario que Meta acepte como plantilla de utilidad costaría
   aproximadamente **COP 88,37 por 30 días** o **COP 91,31 por 31 días**, si
   se entrega una al día. Requiere consentimiento y plantilla aprobada cuando
   aplique; el contenido determina la categoría y una promoción puede ser
   marketing. Revalidar la
   [tarifa oficial](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)
   y la clasificación al lanzar (Meta actualiza precios por trimestre). El MVP
   incluye confirmación al cliente y aviso al propietario por cada reserva;
   solicitar consentimiento para notificaciones y contemplar plantillas cuando
   el propietario no tenga una ventana abierta. No enviar avisos directos a
   cada trabajador en esta fase.
5. **WhatsApp Flows:** validar un prototipo de reserva con Flow CTA en una
   conversación iniciada por el cliente. Confirmar con pruebas que el endpoint
   consulta disponibilidad real del Calendar y reservas locales, revalida el
   horario al enviar y devuelve un error/alternativa clara si dejó de estar
   disponible. Revisar la fecha/calendario y navegación accesible, cifrado,
   versiones y renderizado en dispositivo. El Flow debe delegar al servicio de
   reservas común; no implementar lógica propia de agenda dentro del Flow.
6. **Límite global y borrado:** acordar cuánto dura el contador seudonimizado
   diario y qué pasa si una solicitud de borrado llega antes de medianoche.
7. **Reglas de citas:** confirmar si el límite global de tres es solo por día o
   también hay un máximo de citas futuras simultáneas; definir hasta cuándo se
   puede cancelar una cita confirmada.
8. **Calendar y datos personales:** definir qué ocurre con información de una
   cita guardada en el Calendar del propietario cuando el cliente pide borrar
   sus datos de Seresta.
9. **Suscripción:** definir prueba gratuita, niveles y límites por cantidad de
   trabajadores/barberos y método de cobro. Se propone que el número de
   barberos varíe por plan; los precios, cantidades y cargos incluidos siguen
   pendientes. Modelar los mensajes facturables por cita con un escenario
   preliminar de aproximadamente COP 2.000/barbero/mes a 20–22 citas diarias,
   sin multiplicar por barbero el cupo gratuito de servicio del número central.
10. **Acceso de trabajadores:** documentar que el propietario administra o
    comparte permisos desde Google; decidir si el portal de Seresta necesitará
    roles para propietario y secretaria en el MVP.
11. **Diseño:** acordar logo/identidad, colores y tipografía definitivos de la
    submarca Seresta; mejorar la página pública de producto en iQFeeDex.
12. **UX de WhatsApp:** diseñar para que el cliente inicie desde el enlace y
    escriba primero; evaluar botones/listas para selecciones y WhatsApp Flows
    cuando mejoren accesibilidad o reduzcan errores. Comparar qué pasos
    requieren datos dinámicos frente a navegación fija, y mantener fecha,
    horarios y confirmación integrados con el mismo motor y una alternativa
    por texto.
13. **Resumen para el propietario:** evaluar una solicitud entrante como
    `/resumen` para agenda de hoy/ayer. Verificar identidad y permisos contra
    el local antes de consultar Calendar; decidir el punto de promoción de la
    función y excluir datos de cliente no necesarios.
14. **Dominio:** los dominios definitivos ya están definidos: `iqfeedex.bond`
    (empresa, servicios, portafolio y contacto), `seresta.iqfeedex.bond`
    (presentación comercial de SERESTA, características, planes y demo),
    `app.seresta.iqfeedex.bond` (inicio de sesión y panel de administración de
    negocios) y `api.seresta.iqfeedex.bond` (API y webhook de Meta). Resta su
    configuración en Cloudflare (DNS/SSL/enrutamiento, saliendo de
    `workers.dev`) y la verificación del dominio en Google OAuth.
15. **Despliegue del sitio:** confirmar el pipeline actual de
    `JohanGar-Dev/IQ-DevTech` y validar el enrutamiento de los subdominios de
    Seresta en Cloudflare.

## 11. Referencias del proyecto

- [README del producto](./README.md)
- [Composición actual](./src/index.ts)
- [Contratos de WhatsApp](./src/connectors/whatsapp/whatsapp-connector.ts)
- [Procesador de mensajes](./src/core/messaging/incoming-message-processor.ts)
- [Contrato de agenda](./src/core/reservations/reservation-calendar.ts)
- [Persistencia SQLite local](./src/core/storage/sqlite-storage.ts)
- [Sitio actual de iQFeeDex (URL heredada)](https://iq-devtech.iqdevtech.workers.dev/)
- [Repositorio web con nombre heredado IQ-DevTech](https://github.com/JohanGar-Dev/IQ-DevTech)
- [Repositorio Seresta](https://github.com/FelipeGar17/Seresta)
- [Spike aislado Cloudflare](./spikes/cloudflare-viability/README.md)
