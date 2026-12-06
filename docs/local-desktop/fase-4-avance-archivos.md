# Fase 4 (avance) – Archivos y módulos

Avance inicial de la Fase 4 (asistente de configuración; OAuth in-app completo pendiente), manteniendo modularidad: escritorio en `src/desktop/`, reutilización de validación de `src/config/`, sin tocar `src/core/` ni Intermediario.

## Creados

| Archivo | Ubicación | Responsabilidad |
|---|---|---|
| `config-service.ts` | `src/desktop/main/` | Lectura de borrador, estado, validación y guardado de `negocio.json` usando `parseBusinessConfig`/`ConfigurationError` de `src/config/`. Opera sobre la ruta de configuración activa (`BUSINESS_CONFIG_PATH` o default) sin exponer acceso a FS al renderer. |

## Modificados

| Archivo | Ubicación | Cambio |
|---|---|---|
| `ipc.ts` | `src/desktop/shared/` | Canales/tipos para configuración: `config:get-status`, `config:load`, `config:validate`, `config:save`. |
| `preload.cjs` | `src/desktop/preload/` | API mínima `window.seresta` para estado/carga/validación/guardado de configuración. |
| `main.ts` | `src/desktop/main/` | Registro de handlers IPC de configuración delegando en `config-service`. |
| `index.html` | `src/desktop/renderer/` | Sección de estado de configuración y panel/editor básico (datos del negocio, servicios, horarios por día con un intervalo). |
| `styles.css` | `src/desktop/renderer/` | Estilos del formulario/panel de configuración, filas de servicios/horarios y mensajes de validación. |
| `renderer.ts` | `src/desktop/renderer/` | Lógica de presentación del asistente básico: carga estado/borrador, edición, armado de borrador, validación y guardado vía IPC. |
| `whatsapp-web-connector.ts` | `src/connectors/whatsapp/` | Args de Puppeteer y limpieza de mejor esfuerzo del navegador al cerrar para reducir pestañas/procesos huérfanos sin afectar persistencia (`LocalAuth`/perfil). |

## Pendiente para completar Fase 4

- OAuth de Google Calendar en la app (navegador del sistema + loopback, PKCE/`state`, tokens cifrados con `safeStorage`, selección/validación de `calendarId`, manejo `invalid_grant`, desconexión/revocación).
- Asistente de primera ejecución completo (importar config existente, migración segura copiando a `userData`, detección de instalación previa).
- Mejoras de editor: múltiples intervalos/cierres/políticas avanzadas, UX guiada por pasos, uso de rutas `userData` en modo Electron empaquetado.
