# Rutas de datos

## Principio

Las rutas operativas se inyectan por opciones (`AppPaths`) al runtime y conectores. **No se usan constantes internas ni `process.cwd()` como fuente oculta** para datos de ejecución; los valores por defecto reproducen el comportamiento CLI actual.

## `AppPaths`

| Campo | Default CLI (compatible) | Uso |
|---|---|---|
| `businessConfigPath` | `negocio.json` | Configuración del negocio (`loadBusinessConfig`). |
| `sqliteDatabasePath` | `data/appointments.sqlite` | Base SQLite (conversaciones, reservas, bandeja). |
| `whatsappAuthDataPath` | `.wwebjs_auth` | `dataPath` de `LocalAuth` (sesión WhatsApp Web). |
| `googleAuthDir` | `.google_auth` | Directorio con `client_secret.json` y `tokens.json`. |
| `logsDir` | `logs` | Logs locales rotativos del runtime de escritorio. |

Definidos en `src/runtime/app-paths.ts` (`DEFAULT_APP_PATHS`, `resolveAppPaths`).

## Variables de entorno (CLI)

`src/index.ts` sigue leyendo:

- `BUSINESS_CONFIG_PATH` → `paths.businessConfigPath` (default `negocio.json`)
- `SQLITE_DATABASE_PATH` → `paths.sqliteDatabasePath` (default `data/appointments.sqlite`)

Las rutas de WhatsApp/Google usan los defaults relativos al `cwd` en modo CLI para no cambiar comportamiento.

## Modo escritorio

En Electron, las rutas efectivas se resuelven con `resolveDesktopAppPaths(...)` (`apps/local/src/desktop/main/desktop-paths.ts`):

- Por defecto apuntan a `app.getPath('userData')` (subcarpetas `config/`, `data/`, `whatsapp-auth/`, `google-auth/`, `logs/`), nunca a la carpeta de instalación.
- Los overrides por entorno (`BUSINESS_CONFIG_PATH`, `SQLITE_DATABASE_PATH`, `GOOGLE_AUTH_DIR`, `WHATSAPP_AUTH_DIR`) se respetan y se marcan como no migrables.
- La carpeta `backups/` vive dentro de `userData` y almacena copias locales (`manual`, `pre-update`, `pre-restore`).

## Migración legacy (Fase 5)

- Al abrir la app se **detecta** si hay datos legacy del cwd y no hay datos en el destino de `userData`; no se copia automáticamente.
- La UI muestra una oferta explícita: el usuario decide copiar o empezar de cero.
- La copia es segura: **copia, no mueve**; no sobrescribe destinos existentes; copia sidecars SQLite (`-wal`/`-shm`) cuando aplica.
- La decisión se persiste en `userData/desktop-migration-state.json` (`dismissed`/`completed`) para no volver a preguntar innecesariamente.

## Copias de seguridad (Fase 5)

- Formato: `seresta-local-backup` v1 (JSON) con configuración + base SQLite (base64) + `schemaVersion`.
- Exportar crea un archivo elegido por el usuario; crear copia local guarda en `userData/backups`.
- Antes de actualizar (hook preparado) y antes de restaurar se crea respaldo automático con rotación (últimos 5 por prefijo).
- Restaurar valida el paquete, detiene el runtime, crea respaldo `pre-restore`, restaura config/BD de forma atómica y limpia sidecars WAL/SHM antes de reemplazar la BD.

## Seguridad

`.google_auth/`, `.wwebjs_auth/`, `.wwebjs_cache/`, `negocio.json`, bases de datos, tokens y datos de clientes no se versionan ni se incluyen en instaladores. Ver restricciones en `../AGENTS.md` y `../README.md`.
