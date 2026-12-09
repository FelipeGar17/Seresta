# ADR-002: UI modular en el renderer con Preact, bibliotecas ligeras y esbuild

- **Fecha:** 2026-12-07
- **Estado:** Aceptado

## Contexto

Durante la Fase 4, el renderer de Electron (`src/desktop/renderer/renderer.ts`) creció a un único archivo de más de 1,060 líneas con manipulación imperativa del DOM (`innerHTML`), tipos IPC duplicados, uso de `any` y una sola pantalla recargada con un modal extenso difícil de escanear en la prueba manual del 06/12/2026.

El usuario solicitó rediseñar la estructura y experiencia visual con menú lateral (`Inicio`, `Barberos`, `Conexiones`, `Configuración`, `Ayuda`), lenguaje directo con avisos emergentes y confirmaciones claras, y apoyarse en bibliotecas ligeras mantenidas en lugar de manipulación manual del DOM, manteniendo intacta la CSP estricta (`default-src 'self'; style-src 'self'; script-src 'self'`) y el aislamiento del proceso renderer.

## Decisión

1. **Componentes tipados con Preact (`preact`):** 3 KB, JSX con TypeScript estricto (`src/desktop/renderer/tsconfig.json`, cero `any`), escapado automático de texto/atributos (elimina interpolaciones en `innerHTML`).
2. **Iconografía y avisos locales:**
   - `@tabler/icons-preact` (iconos SVG con tree-shaking, sin CDN ni fuentes externas).
   - `notyf` para notificaciones emergentes inmediatas que afirman o niegan el resultado de cada acción.
   - `sweetalert2` (variante ESM `dist/sweetalert2.esm.js` + CSS compilado, sin inyección dinámica de `<style>`) para confirmaciones explícitas antes de acciones con impacto (detener Seresta, cerrar agenda del día, desactivar barbero, descartar cambios).
   - `driver.js` (adaptado en el bundle para usar `style.setProperty` en lugar de `.style.cssText`, cumpliendo `style-src 'self'`) para recorridos interactivos iluminados con el avatar de Seresta integrado en cada paso, acompañado de animaciones CSS `@keyframes` aceleradas por GPU (`transform`/`opacity`) y recursos ligeros `.webp`, `.svg` e icono multirresolución `.ico` más escena corta `seresta-celebracion.webm` que se desmonta al finalizar.
3. **Empaquetado solo del renderer con `esbuild` (`scripts/build-desktop-renderer.mjs`):** genera `dist/src/desktop/renderer/renderer.js` y `renderer.css` locales, cumpliendo `script-src 'self'` y `style-src 'self'` sin servidor externo ni acceso a red. El proceso principal y el núcleo siguen compilándose con `tsc`.
4. **Preservación por identidad (`originalId`):** al editar servicios o barberos, los metadatos existentes (`cierres`, `calendarUrl`, `aliases`, `descripcion`) se preservan buscando por `originalId` y nunca por índice `[index]`.

## Consecuencias

- Se elimina el monolito `renderer.ts`, la duplicación de tipos con `src/desktop/shared/ipc.ts` y la duplicación del editor de horarios (ahora unificado en `components/HoursEditor.tsx` con soporte multi-tramo).
- `npm run build` conserva la compilación de servidor/CLI y proceso principal; `npm run build:desktop` ejecuta `tsc`, verifica tipos del renderer (`tsc -p src/desktop/renderer/tsconfig.json`) y empaqueta assets locales.
