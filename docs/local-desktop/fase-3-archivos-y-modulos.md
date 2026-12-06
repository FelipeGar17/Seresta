# Fase 3 – Archivos y módulos (QR, estado y diagnósticos)

Documentación de los archivos creados/modificados en la Fase 3, con su ubicación y responsabilidad. Respeta la separación de productos: **Seresta Local (escritorio)** vive en `src/desktop/` y reutiliza `src/runtime/`/`src/core/`/conectores existentes; **no** incluye ni acopla código de Seresta Intermediario (`spikes/`, `tests/cloudflare-spike/`, `PLAN_TRABAJO_SERESTA_INTERMEDIARIO.md`).

## Creados

| Archivo | Ubicación | Responsabilidad |
|---|---|---|
| `qr.ts` | `src/desktop/main/` | Convierte el string QR emitido por el runtime en un **data URL** (imagen PNG en memoria) para la UI. Usa `qrcode`. No guarda en disco ni registra el contenido del QR. |
| `diagnostics.ts` | `src/desktop/main/` | Almacén acotado de eventos de diagnóstico **sanitizados** (sin mensajes de clientes, tokens, teléfonos; redacción de correos/números largos/rutas de usuario) y construcción de instantáneas exportables (`DiagnosticSnapshot`). |
| `desktop-runtime-service.ts` | `src/desktop/main/` | Orquestación de estado de escritorio: ciclo de vida del runtime (real o simulado), mapeo de eventos (`qr/ready/disconnected/error/calendar-ok/config-ok`) a estado global y por componente (WhatsApp/Calendar/Bandeja), generación de QR, acciones `Reintentar` y `Reautorizar` (guía segura), y fuente de datos para diagnóstico. No contiene lógica de negocio de reservas/NLP. |

## Modificados

| Archivo | Ubicación | Cambio |
|---|---|---|
| `main.ts` | `src/desktop/main/` | Bootstrap de Electron: ventana segura, instancia única, IPC de lista blanca, delegación al `DesktopRuntimeService`, exportación de diagnóstico con diálogo de guardado (`dialog.showSaveDialog` + escritura controlada en main). |
| `ipc.ts` | `src/desktop/shared/` | Contrato IPC/tipos ampliado: estados por componente, acciones, snapshot con `whatsappQrDataUrl` (solo en memoria/UI), eventos de diagnóstico y canales `runtime:retry`, `runtime:request-reauth`, `diagnostics:get`, `diagnostics:export`. |
| `preload.cjs` | `src/desktop/preload/` | API mínima y segura en `window.seresta` para iniciar/detener/reintentar, solicitar reautorización, obtener/exportar diagnóstico y suscribirse a estado (sin exponer Node/IPC genérico). |
| `index.html` | `src/desktop/renderer/` | UI ampliada: sección de QR (oculta cuando no aplica), tarjetas de estado por componente con acciones, panel de diagnóstico y exportación. CSP mantiene `img-src 'self' data:` para el QR en memoria. |
| `styles.css` | `src/desktop/renderer/` | Estilos de QR, pills de estado por componente, acciones, panel de diagnóstico y responsividad, conservando la paleta de Seresta. |
| `renderer.ts` | `src/desktop/renderer/` | Presentación sin lógica de negocio: renderiza snapshot/QR/acciones/diagnóstico y delega operaciones al preload/IPC. |
| `package.json`, `package-lock.json` | raíz | Dependencia `qrcode` y tipos `@types/qrcode` para generación de QR en proceso principal. |

## Dependencias y límites

- **WhatsApp:** la obtención del QR/eventos sigue dependiendo del conector `src/connectors/whatsapp/*` (whatsapp-web.js) y del contrato/eventos del runtime; el renderer/main de escritorio solo consumen el evento/estado normalizado. Esto mantiene aislado un futuro cambio de adaptador.
- **Core:** `src/core/` no se modificó ni importa Electron/UI.
- **Intermediario:** sin referencias ni código compartido accidental con Cloudflare/WhatsApp Business Cloud API.
- **Seguridad/privacidad:** QR no se persiste ni se loguea; diagnóstico excluye mensajes de clientes, tokens y teléfonos, y redacta identificadores sensibles cuando aparecen en mensajes técnicos.
