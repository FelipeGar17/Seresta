# Evaluación de WhatsApp Web para Seresta Local

**Fecha de consulta:** 12 de noviembre de 2026  
**Alcance:** comparación de `whatsapp-web.js` y OpenWA v5 para una aplicación Electron local en Windows y macOS. No cubre Seresta Business ni la API de Meta.

## Decisión ejecutiva

**La recomendación de corto plazo sigue siendo `whatsapp-web.js`, pero no por el Electron 33 fijado actualmente.** Electron 33 fuera de soporte sí es un riesgo y debe actualizarse antes de publicar; no debe usarse como restricción permanente al comparar las bibliotecas.

OpenWA v5 es técnicamente viable con un Electron soportado que integre Node compatible. La incompatibilidad actual es solucionable: la política de Electron soporta sus tres versiones estables más recientes y, por ejemplo, Electron 44 integra Node 24.18.1, superior al mínimo documentado por OpenWA. La razón para no migrar solo por flexibilidad multiplataforma es:

1. Tanto OpenWA con su driver Puppeteer como `whatsapp-web.js` usan Chromium/Puppeteer y comparten la mayor parte del trabajo por OS y arquitectura. Más drivers no significan automáticamente más sistemas operativos o más navegadores de WhatsApp Web compatibles.
2. El driver Playwright de OpenWA no mejora la compatibilidad con Windows 10: los requisitos publicados por Playwright hoy indican Windows 11+ y macOS 14+. Además, no hay una matriz de OpenWA que certifique WhatsApp Web en todas las combinaciones driver/navegador.
3. No hay términos públicos que resuelvan si una licencia de funciones restringidas cubre una, varias o todas las instalaciones de clientes. Los botones/listas requieren Insiders o superior, y ciertos envíos a números que no son contactos pueden requerir Restricted o Premium.
4. El navegador aún debe empaquetarse y validarse por sistema operativo y arquitectura. Lightpanda no es una salida de producción para Windows.

Por tanto, el Electron 33 actual **sí es riesgoso para distribuir**, pero actualizarlo resuelve esa parte para ambas opciones. OpenWA podría reevaluarse si se obtiene por escrito el alcance y costo de licencias para el modelo comercial y supera una prueba de empaquetado en cada plataforma objetivo.

La decisión no significa que `whatsapp-web.js` tenga una garantía de estabilidad superior. Ambas bibliotecas automatizan WhatsApp Web de forma no oficial y dependen de cambios que controla WhatsApp. La ventaja inmediata de `whatsapp-web.js` es el menor riesgo de cambio para Seresta: ya está integrado y ejercitado; OpenWA no ha sido probado en este producto.

## Foto del proyecto y versiones consultadas

- El lockfile del proyecto fija `whatsapp-web.js` **1.34.7**, Puppeteer **24.38.0** y Electron **33.4.11**. El registro npm consultado ya publica `whatsapp-web.js` **1.34.8** y OpenWA **5.10.0**; conviene actualizar y volver a validar el lockfile antes de empaquetar, no durante esta evaluación.
- La documentación oficial de `whatsapp-web.js` exige Node.js 18 o posterior; tanto la versión fijada de la biblioteca como Puppeteer 24.38.0 declaran Node `>=18`. Por ese criterio, el Node integrado actual de Electron satisface el mínimo publicado.
- Electron 33.4.11 integra Chromium 130 y Node 20.18.3, y la página oficial marca Electron 33 como fuera de soporte. No se recomienda distribuir esa versión: actualizar Electron es una tarea de seguridad aparte, necesaria antes del piloto.
- OpenWA documenta Node.js `>=22.21.1`. No hay una matriz oficial que certifique combinaciones concretas de OpenWA, Electron, Node, driver y navegador, ni que garantice compatibilidad con el Electron fijado por Seresta.

Las versiones de los paquetes y sus `engines` no son una certificación de la combinación completa. Mantener versiones fijadas y verificar cada instalador en máquinas limpias sigue siendo obligatorio.

## Comparación técnica

| Criterio | `whatsapp-web.js` | OpenWA v5 | Evaluación para Seresta Local |
|---|---|---|---|
| Estabilidad de conexión | Biblioteca madura y ya usada en Seresta. Requiere Puppeteer y depende de la interfaz privada de WhatsApp Web. | Línea v5 con releases estables y un runtime más amplio; también automatiza WhatsApp Web. Su mayor superficie no demuestra por sí sola mayor estabilidad. | No hay un benchmark público comparable de disponibilidad o recuperación. En este proyecto, mantener la integración ejercitada es el riesgo menor. |
| Electron/Node | Mínimo Node 18; compatible con el mínimo de Electron 33. El runtime de Electron y el navegador de Puppeteer son piezas distintas. | La guía actual pide Node 22.21.1+. No es apropiado asumir que corre en el proceso principal del Electron 33 actual. Puede requerir subir Electron y validar, o empaquetar un Node separado en un proceso hijo. | Ventaja actual de `whatsapp-web.js`; Electron 33 igualmente debe actualizarse antes de distribución. |
| Browser driver | Puppeteer, un driver principal. Menos decisiones y una ruta ya integrada. | Drivers separados para Puppeteer y Playwright; Lightpanda es experimental para WhatsApp. | La abstracción facilita cambiar de implementación, no garantiza equivalencia de capacidades ni vuelve los drivers intercambiables sin pruebas. |
| Chromium/navegador | La dependencia Puppeteer administra una versión compatible. El navegador debe llegar al instalador o descargarse en el equipo. La guía advierte que puede faltar si se bloquea el script de instalación. | El driver Puppeteer usa `puppeteer-core`: por defecto provisiona Chrome for Testing/Chromium en caché al arrancar; permite provisionarlo durante el build con `ensureBrowser` y fijar `download: 'never'`. Playwright también exige gestionar su navegador. | Ninguna elimina el trabajo de seleccionar, incluir, actualizar y probar un navegador. Evitar descargas en el primer arranque del cliente. |
| Lightpanda | No aplica. | Baja compatibilidad, sin renderizado/capturas/video y soporte de WhatsApp experimental; en Windows requiere WSL2. | No usar para el instalador Windows de producción. |
| Mensajes y remitente | Recepción y envío de texto; eventos de mensaje incluyen el chat/remitente. | `onMessage`, envío y metadatos `from`/`sender`/`chatId`; admite también identidades LID. | Ambas cubren el flujo básico; los identificadores deben normalizarse y conservarse según el contrato de Seresta. |
| Multimedia | Envía/recibe imágenes, audio y documentos; video requiere Google Chrome según la documentación del proyecto. | Tiene envío/recepción de medios y opciones de archivo; no transcodifica y sigue limitado por WhatsApp/recipient. | Ambas cubren la necesidad, pero hay que probar los formatos exactos que usará el producto. |
| Desconexión/recuperación | Eventos de ciclo de vida; Seresta ya implementa `disconnected`, reintentos y autenticación local en su adaptador. | Eventos `session.connection.disconnected`/`client.ready`; la aplicación debe implementar su política de reinicio. El perfil persistente permite intentar restaurar al relanzar. | Las dos exponen eventos; ninguna garantiza una reconexión autónoma después de cualquier fallo. |
| Sesión persistente | `LocalAuth` almacena el perfil local; `dataPath` es configurable. | `sessionId` y `userDataDir` identifican el perfil; se restaura al iniciar con el mismo perfil válido. | Iguales en concepto: guardar fuera del instalador, protegerlo como credencial y pedir QR otra vez si WhatsApp cierra la sesión o el perfil se daña. |
| Varias cuentas | Se pueden instanciar clientes con `clientId` separados. | Admite varias sesiones; cada runtime posee un contexto de navegador. | Seresta Local necesita una cuenta por negocio; la capacidad para varias cuentas no justifica migrar. |
| Sistemas y arquitecturas | Puppeteer documenta Chrome for Testing para Windows x64 y macOS x64/arm64. | Su driver Puppeteer requiere provisionar en el mismo OS/arquitectura; el driver Playwright añade su propia matriz de requisitos y navegadores. | Para Windows x64 y Mac Intel/Apple Silicon ambas son candidatas; OpenWA no ofrece una ventaja multiplataforma demostrada. Windows ARM64 requiere una prueba específica. |
| Consumo | Chromium/Puppeteer es el costo dominante esperado. No se encontró una medición comparable para la carga de Seresta. | Chrome/Playwright también usa un navegador completo; cada sesión consume recursos. La documentación recomienda medir en el host real. | No declarar ganador sin medir. Lightpanda no es una optimización válida para este caso en Windows. |
| Botones/listas | Marcados como obsoletos/no disponibles en la lista de funciones actual del proyecto. | La API `sendInteractive` documenta botones, listas y otros formatos, pero requiere licencia Insiders o superior. Que el método devuelva un ID confirma el envío, no que la app receptora lo muestre o permita interactuar; la propia documentación exige validar el método en la versión desplegada. | Potencial ventaja de OpenWA, no imprescindible para el menú textual actual de Seresta ni una capacidad garantizada sin prueba. |
| Mantenimiento de Seresta | Adaptador implementado y arquitectura ya abstraída mediante `WhatsAppConnector`. | Requiere otro adaptador, nueva versión de Node/runtime, pruebas y revisión de términos. | Evitar una migración sin beneficio probado. |

### ¿Es sencillo cambiar Puppeteer por Playwright en OpenWA?

OpenWA presenta drivers como una capa y `createClient()` recibe el driver. Eso permite conservar parte de la lógica que usa la fachada del cliente, pero **no es evidencia de compatibilidad drop-in**. Se deben cambiar dependencias/configuración, provisionamiento del navegador y empaquetado; luego hay que certificar las operaciones realmente usadas (autenticación, QR, recepción, medios, cierre, desconexión y restauración) con cada driver. Las capacidades no universales de un driver no se resuelven cambiando una opción.

Lightpanda no debe considerarse una tercera ruta equivalente: su documentación declara bajo nivel de compatibilidad y soporte de WhatsApp experimental; en Windows se ejecuta en WSL2.

## Compatibilidad multiplataforma y arquitectura

La flexibilidad relevante no es solo la API de la biblioteca: el instalador debe coincidir con el OS, arquitectura de CPU, Electron, módulo nativo y navegador incluidos. No se distribuye un único binario para “Windows/Mac y cualquier cantidad de bits”; se construye y valida cada destino.

| Destino | Viabilidad del navegador automatizado | Implicación para Seresta |
|---|---|---|
| Windows 10 x64 | Chrome/Chrome for Testing documenta Windows 10 o posterior para Intel/x64; ambos adaptadores Puppeteer son candidatos. | Técnicamente posible, pero Windows 10 terminó soporte general el 14-oct-2025. En nov-2026 hay que tratarlo como sistema sin actualizaciones de seguridad para la mayoría de usuarios y decidir explícitamente si se admite. |
| Windows 11 x64 | Es el destino más directo para ambas opciones con Chromium empaquetado. | Buen objetivo inicial de escritorio. |
| Windows ARM64 | Chrome indica Windows 11+ para CPU ARM, mientras que los requisitos publicados de Puppeteer listan Windows x64, no Windows ARM64. | No prometer compatibilidad nativa por elegir OpenWA; probar browser, Electron y módulos nativos en hardware ARM. La emulación x64 no equivale a soporte nativo. |
| macOS Intel x64 / Apple Silicon arm64 | Puppeteer lista ambas arquitecturas de macOS. OpenWA Puppeteer documenta provisionar en el mismo OS/arquitectura que producción. | Compilar y probar ambos artefactos; fijar el mínimo de macOS según la versión de Electron y el navegador elegidos. |
| Windows x86 (32 bits) | No figura entre las plataformas de Chrome for Testing documentadas por Puppeteer. | No ofrecerlo como destino de Seresta con esta arquitectura; fijar x64 como mínimo de Windows salvo que una PoC demuestre otra ruta mantenible. |

La documentación actual de Playwright exige Windows 11+ y macOS 14+. Por ello, Playwright no es una ventaja si Seresta debe seguir funcionando en Windows 10 o Macs anteriores; las versiones exactas mínimas deben volver a verificarse al fijar dependencias. Y aunque una herramienta genérica permita Firefox/WebKit, eso **no certifica** que OpenWA o `whatsapp-web.js` funcionen con WhatsApp Web en esos navegadores: mantener Chromium fijado es más reproducible que depender del navegador que cada cliente tenga instalado.

Además, Seresta usa `better-sqlite3`, un módulo nativo: al incorporar macOS y/o ARM no basta compilar TypeScript, hay que producir y verificar paquetes por plataforma/arquitectura y reconstruir el módulo para el ABI de Electron correspondiente. Esto aplica por igual a ambos conectores.

### Sesiones, cierre inesperado y reinicio del PC

Ambas bibliotecas guardan la autenticación en un perfil persistente del navegador. Si Seresta se cierra, al próximo inicio debe usar el mismo directorio y esperar a que WhatsApp confirme que la sesión está lista; un proceso que responde no equivale a una sesión conectada. Un cierre abrupto puede interrumpir escrituras; revocación del dispositivo, perfil ausente/dañado o timeout pueden exigir volver a escanear el QR.

OpenWA documenta explícitamente restaurar con el mismo `sessionId` y `userDataDir`, y emitir eventos de desconexión. Aun así, la aplicación debe reiniciar el runtime y supervisar el estado. `whatsapp-web.js` tiene `LocalAuth` y Seresta ya incorpora recuperación acotada. Guardar sesiones bajo `app.getPath('userData')` es correcto en ambos casos; nunca dentro de `asar` ni de la carpeta de instalación.

### Empaquetado Windows: ¿puede el cliente instalar solo Seresta?

**Sí, técnicamente, con cualquiera de las dos**, incluyendo Electron/Node y el navegador en el instalador. El usuario no necesita instalar Node, npm ni el navegador por separado. Pero ninguna biblioteca entrega por sí sola el instalador autocontenido:

- Electron incluye su propio Chromium para la interfaz.
- El runtime automatizador necesita un navegador que Puppeteer/Playwright pueda lanzar. Al incluir Chromium de Puppeteer habrá otro navegador y aumentará el tamaño. El instalador debe contenerlo, resolver su ruta y desempaquetar los binarios que no puedan ejecutarse desde `asar`.
- Las actualizaciones del runtime/navegador deben probarse juntas; el build debe fallar explícitamente si falta el navegador, en vez de intentar descargarlo en el primer inicio.
- Perfiles, configuración, SQLite, tokens y logs van fuera del ejecutable en `userData`. Las credenciales y sesiones no se copian al instalador.
- La versión Electron 33 actual ya está fuera de soporte. El código de empaquetado todavía tiene que demostrar instalación, actualización y recuperación en Windows limpio; la existencia de Electron en `devDependencies` no lo demuestra.
- No se encontró una guía oficial específica de integración con Electron/electron-builder/NSIS para ninguna de las dos bibliotecas. La compatibilidad del paquete final es una tarea de Seresta que se debe probar, no una garantía de la biblioteca.

OpenWA ofrece una estrategia explícita para preaprovisionar Chrome y evitar descargas al arrancar, pero no reduce el trabajo de empaquetado. `whatsapp-web.js` tiene menos cambios de arquitectura en este repositorio y su dependencia incluye la gestión de Puppeteer, aunque el Chromium debe quedar correctamente en el artefacto.

## Licencias, precio y distribución comercial

### `whatsapp-web.js`

La biblioteca está bajo Apache-2.0, que permite uso y redistribución comercial sujeto a sus condiciones de licencia y avisos. No tiene una clave comercial por negocio para las funciones base. El instalador completo también debe conservar avisos/licencias de Puppeteer, Chromium, Electron y el resto de dependencias; auditar el árbol de dependencias antes de publicar.

### OpenWA

- No inferir la licencia del paquete desde la licencia declarada por la raíz del monorepo: esta dice Apache-2.0, mientras que el paquete que se integraría, `@open-wa/wa-automate`, incluye **Hippocratic + Do Not Harm (H-DNH) 1.1** en su `LICENSE.md`. Ese texto permite vender y redistribuir, pero exige redistribuir OpenWA y modificaciones bajo esos términos, informar a los receptores y respetar sus exclusiones éticas y obligaciones de cumplimiento/indemnidad. Es una licencia con condiciones distintas de Apache-2.0; revisar también la licencia de cada paquete incluido y obtener revisión legal antes de distribuir.
- El README de OpenWA también indica que usar el proyecto implica aceptar su ToS. Ese documento contiene cláusulas no estándar y afirmaciones de alcance muy amplio; no es una base para asumir que las obligaciones son exigibles o irrelevantes. Revisar la licencia y el ToS con asesoría legal antes de distribuir.
- El envío ordinario a chats/contactos existentes aparece como no restringido en el esquema actual. El runtime añade una comprobación: enviar a números que no son contactos puede requerir Restricted o Premium. Para Seresta, que responde a clientes, hay que probar ese recorrido exacto y no asumir que por ser “reply” queda libre de licencia.
- `sendInteractive` (botones, listas, formularios, etc.), además de ciertos métodos, exige Insiders o superior. La tabla de métodos puede cambiar entre releases; se debe revisar la versión empaquetada.
- La documentación no publica un precio fijo: remite al flujo de compra actual. También dice que no define el alcance multiusuario, por cuenta, por sesión, por despliegue de cliente ni reglas de transferencia. La clave se valida en el contexto de la cuenta host/sesión. **No se puede confirmar con la información pública si es una compra por instalación, por sesión o un acuerdo distinto**, ni presupuestar el costo por cliente.
- Antes de distribuirla, pedir confirmación escrita al proveedor sobre: derecho a redistribuir el runtime dentro de Seresta Local; clave embebida vs. suministrada por cada negocio; unidades de licencia y transferencia; costo recurrente/soporte; uso del envío a clientes no guardados como contactos; y comportamiento cuando el servicio de validación no está disponible. No incluir una clave privada en el instalador sin autorización expresa.

Por este criterio, OpenWA podría sumar costo por funciones o envíos que el negocio necesita, mientras que el alcance de ese costo para muchas instalaciones no es estimable todavía. No equivale a decir que toda mensajería OpenWA sea de pago.

## Riesgo común: dependencia de WhatsApp Web

OpenWA declara expresamente que no está afiliado a Meta/WhatsApp y que el uso puede causar restricciones de cuenta; `whatsapp-web.js` también accede a funciones internas de WhatsApp Web. Ninguna ofrece la estabilidad contractual de una API oficial. Cambiar de biblioteca puede cambiar el momento en que una actualización rompe el flujo, pero no elimina el riesgo de cambios de protocolo, cierre de sesión o restricciones de cuenta. Para Seresta Local, aislar sesiones, limitar reintentos, mantener cola durable, registrar errores sin contenido sensible y permitir volver a vincular son controles importantes con ambas.

## PoC: decisión y condiciones para reabrirla

**No se crea una PoC OpenWA en esta aclaración.** OpenWA es técnicamente viable con Electron actualizado, pero la flexibilidad de drivers por sí sola no justifica el costo de migrar ni elimina las dudas de licenciamiento. Antes de una PoC comparativa debe definirse la matriz real (Windows 10/11 x64, Windows ARM64 y/o macOS Intel/Apple Silicon) y aclararse el alcance comercial de las licencias. Una prueba solo en Windows x64 no demostraría compatibilidad en Mac ni Windows ARM.

Si se decide hacerla, la PoC debe ser un proyecto aislado, sin cambios al motor ni al adaptador actual, y ejecutarse en cada destino que se quiera anunciar. Debe incluir:

1. Build por OS/arquitectura en máquinas limpias sin Node; instalador que incluya runtime y Chromium y no descargue binarios al primer inicio.
2. Inicio/QR, recepción, respuesta a un remitente no guardado, remitente normal y LID, multimedia y evento de desconexión.
3. Cierre normal y terminación forzada del proceso; reabrir Seresta y verificar sesión, estado listo, cola de mensajes y necesidad/no necesidad de QR.
4. Actualizar de versión N a N+1 conservando perfiles en `userData`; desinstalar sin borrar datos por defecto.
5. Medir RAM/CPU en reposo, al vincular y con tráfico representativo en el mismo equipo, versión de WhatsApp Web, resolución y modo headless que `whatsapp-web.js`.
6. Repetir esa misma matriz con `whatsapp-web.js` como control. No probar con el runtime productivo abierto ni utilizar conversaciones/datos de clientes.

El proyecto ya tiene un adaptador `whatsapp-web.js` y su ciclo de reconexión; según el registro de continuidad, el uso manual autenticado de ese runtime ya fue comprobado. **Eso no demuestra todavía que el instalador Electron funcione**, y esa es la prueba de distribución que conviene priorizar.

## Siguiente paso recomendado

1. Mantener `whatsapp-web.js` y no migrar el motor.
2. Actualizar Electron a una de sus versiones estables con soporte vigente, comprobando el Node integrado frente a cada paquete.
3. Elegir explícitamente destinos (recomendación inicial: Windows x64 y macOS x64/arm64; Windows ARM y Windows 10 como compatibilidad a validar), empaquetar Chromium por destino y persistir `LocalAuth` bajo `userData`.
4. Medir y probar cierre/reinicio/actualización antes de un piloto.
5. Reabrir OpenWA solo con respuestas comerciales escritas y una matriz técnica aprobada para el Electron/Node que realmente se distribuya.

## Fuentes primarias

- [OpenWA: SDK / runtime embebido](https://openwa.dev/docs/getting-started/custom-code)
- [OpenWA: repositorio v5, drivers y licencia](https://github.com/open-wa/wa-automate-nodejs)
- [OpenWA: driver Puppeteer y provisionamiento del navegador](https://openwa.dev/docs/reference/workspaces/packages/driver-puppeteer)
- [OpenWA: driver Playwright](https://openwa.dev/docs/reference/workspaces/packages/driver-playwright)
- [OpenWA: driver Lightpanda y limitaciones Windows](https://openwa.dev/docs/reference/workspaces/packages/driver-lightpanda)
- [OpenWA: Node, mensajes, medios y eventos](https://openwa.dev/docs/guides/messages)
- [OpenWA: autenticación, persistencia y recuperación](https://openwa.dev/docs/guides/authentication-flow)
- [OpenWA: funciones licenciadas](https://openwa.dev/docs/licensing/licensed-features)
- [OpenWA: formatos interactivos y caveat de entrega/renderizado](https://openwa.dev/docs/guides/interactive-messages)
- [OpenWA: precio y alcance de licencias](https://openwa.dev/docs/licensing/pricing)
- [OpenWA: licencia H-DNH 1.1](https://github.com/open-wa/wa-automate-nodejs/blob/master/LICENSE.md)
- [OpenWA: licencia dentro del paquete `@open-wa/wa-automate`](https://github.com/open-wa/wa-automate-nodejs/blob/master/packages/wa-automate/LICENSE.md)
- [OpenWA: términos de uso publicados](https://github.com/open-wa/wa-automate-nodejs/blob/master/tos.md)
- [`whatsapp-web.js`: requisitos y funciones](https://github.com/wwebjs/whatsapp-web.js)
- [`whatsapp-web.js`: autenticación local y persistencia](https://wwebjs.dev/guide/creating-your-bot/authentication.html)
- [`whatsapp-web.js`: envío y recepción de multimedia](https://wwebjs.dev/guide/creating-your-bot/handling-attachments.html)
- [`whatsapp-web.js`: licencia Apache-2.0](https://github.com/pedroslopez/whatsapp-web.js/blob/main/LICENSE)
- [Puppeteer: instalación y descargas automáticas](https://pptr.dev/guides/installation)
- [Puppeteer: sistemas y arquitecturas compatibles](https://pptr.dev/guides/system-requirements)
- [Playwright: requisitos de sistema](https://playwright.dev/docs/intro#system-requirements)
- [Electron: política de soporte de versiones](https://www.electronjs.org/docs/latest/tutorial/electron-timelines)
- [Electron: plataformas y arquitecturas de instalación](https://www.electronjs.org/docs/latest/tutorial/installation)
- [Electron 44.0.0: Node.js integrado](https://releases.electronjs.org/release/v44.0.0)
- [Electron 33.4.11: Node/Chromium incluidos y fin de soporte](https://releases.electronjs.org/release/v33.4.11)
- [Chrome: requisitos de Windows por arquitectura](https://support.google.com/chrome/a/answer/7100626?hl=en)
- [Microsoft: fin de soporte de Windows 10](https://learn.microsoft.com/en-us/lifecycle/announcements/windows-10-end-of-support)
