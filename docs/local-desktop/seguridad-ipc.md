# Seguridad IPC y ventana (Fase 2)

## Configuración de `BrowserWindow`

- `contextIsolation: true`
- `nodeIntegration: false`
- `sandbox: true`
- `preload` único (`src/desktop/preload/preload.cjs`), API mínima expuesta vía `contextBridge` (`window.seresta`).

## Canales (lista blanca)

Definidos en `src/desktop/shared/ipc.ts`:

- `runtime:start` (invoke): solicita inicio del runtime.
- `runtime:stop` (invoke): solicita detención.
- `runtime:get-status` (invoke): obtiene instantánea de estado.
- `runtime:status` (send, main → renderer): actualizaciones de estado.
- `runtime:event` (send, main → renderer): eventos de runtime para UI.

No se expone `ipcRenderer` genérico ni módulos Node al renderer. No se usa `remote`.

## Navegación y contenido externo

- Sin carga de contenido remoto: la ventana carga `index.html` local (`loadFile`).
- `setWindowOpenHandler`: deniega apertura en ventana nueva; URLs `http/https` permitidas se abren con `shell.openExternal` (validación de protocolo), otras se bloquean.
- `will-navigate`: se previene navegación fuera de la vista local; enlaces externos seguros se delegan al sistema.
- CSP estricta en `index.html` (`default-src 'self'`, sin `connect-src`, sin `object-src`, sin inline scripts).

## Datos sensibles

- No registrar mensajes de clientes, tokens ni teléfonos completos en logs/UI (reforzar en Fases 3/4).
- Estado/UI muestra detalles operativos generales (p. ej. calendario conectado) evitando exponer secretos.

## Fase 3

- Canales añadidos (lista blanca): `runtime:retry`, `runtime:request-reauth`, `diagnostics:get`, `diagnostics:export`.
- `diagnostics:export` muestra diálogo de guardado en main y escribe JSON sanitizado solo en la ruta elegida por el usuario; el renderer no recibe acceso directo al sistema de archivos.
- El QR se transmite como data URL por estado IPC para renderizado en UI (`img-src ... data:` en CSP); no se persiste ni se registra en diagnóstico.

## Pendientes

- Bandeja del sistema, inicio con Windows y apagado limpio desde bandeja (decisiones ya tomadas, implementar según fases).
- Validación adicional de payloads IPC cuando se incorporen formularios/asistente (Fase 4).
