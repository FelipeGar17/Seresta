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
| `logsDir` | `logs` | Reservado para logs de escritorio (Fases 2/3+). |

Definidos en `src/runtime/app-paths.ts` (`DEFAULT_APP_PATHS`, `resolveAppPaths`).

## Variables de entorno (CLI)

`src/index.ts` sigue leyendo:

- `BUSINESS_CONFIG_PATH` → `paths.businessConfigPath` (default `negocio.json`)
- `SQLITE_DATABASE_PATH` → `paths.sqliteDatabasePath` (default `data/appointments.sqlite`)

Las rutas de WhatsApp/Google usan los defaults relativos al `cwd` en modo CLI para no cambiar comportamiento.

## Modo escritorio (planificado)

En Electron, todas las rutas de datos persistentes deben apuntar a `app.getPath('userData')` (o subdirectorios dentro), nunca a la carpeta de instalación. La migración desde una instalación local previa debe **copiar** (no mover) `negocio.json`, `data/`, `.wwebjs_auth` y `.google_auth` a `userData` (Fase 5).

## Seguridad

`.google_auth/`, `.wwebjs_auth/`, `.wwebjs_cache/`, `negocio.json`, bases de datos, tokens y datos de clientes no se versionan ni se incluyen en instaladores. Ver restricciones en `../AGENTS.md` y `../README.md`.
