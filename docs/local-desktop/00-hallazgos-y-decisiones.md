# 00 · Hallazgos y decisiones (Fase 0, referencia)

Resumen de análisis previo a la implementación de la Fase 1, alineado con [../PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md](../PLAN_TRABAJO_SERESTA_LOCAL_ELECTRON.md) (decisiones tomadas el 10/nov/2026).

## Hallazgos principales

- **Runtime acoplado a CLI/cwd:** `src/index.ts` componía todo en `main()` (config, Calendar, SQLite, WhatsApp, mantenimiento, señales, `console/process.exitCode`) sin API reutilizable.
- **Rutas relativas por defecto:** `BUSINESS_CONFIG_PATH` → `negocio.json`, `SQLITE_DATABASE_PATH` → `data/appointments.sqlite`; SQLite crea directorios relativos a `cwd`.
- **WhatsApp hardcodeado:** `LocalAuth` con `clientId: 'sistema-citas'` y `dataPath: '.wwebjs_auth'`; QR solo por terminal (`qrcode-terminal`); `puppeteer.headless` por defecto `false`.
- **Google OAuth hardcodeado:** `.google_auth` en `process.cwd()`, archivos `client_secret.json`/`tokens.json`, redirect loopback fijo `http://127.0.0.1:3000/oauth2callback`; CLI de auth orientada a terminal.
- **Núcleo reusable:** `src/core/**` sin dependencias de Electron/infra; contratos de conectores y almacenamiento inyectables.
- **Riesgos de empaquetado:** `better-sqlite3` (nativo, rebuild para Electron), Chromium/Puppeteer de `whatsapp-web.js`, tamaño, ESM/`dist`, firma y updater.

## Decisiones vigentes

Ver sección 5 del plan: electron-builder, NSIS por usuario (solo Windows), `tsc`+`dist` inicial, updater GitHub Releases/canal estable, sin firma inicial, OAuth del producto en producción con loopback+PKCE+`state`, headless por defecto en app instalada, QR como data URL en main→renderer, datos en `userData`, migración copiando, backups automáticos+exportación, arranque automático con la app y cierre a bandeja.

## Pendientes de decisión técnica

- Proceso hijo vs proceso principal para el runtime (Fase 2, ADR).
- Adopción de DPoP y scope exacto de Calendar (Fase 4, ADR).
