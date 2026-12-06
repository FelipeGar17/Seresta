# Solución de problemas – Escritorio (Electron)

## `npm run desktop:dev` funciona, pero `npm run desktop:dev:real` no

`desktop:dev` usa `SERESTA_DESKTOP_SIMULATE=1` (sin WhatsApp/Calendar/BD reales). `desktop:dev:real` inicia el runtime real con los defaults CLI (`negocio.json`, `data/appointments.sqlite`, `.wwebjs_auth`, `.google_auth` en el directorio de trabajo actual) salvo variables/rutas configuradas.

Revisa lo siguiente y comparte el **mensaje de error exacto** (UI o consola) para diagnosticar con precisión:

1. **Módulo nativo `better-sqlite3` (causa frecuente en Electron)**
   - Síntoma típico: error al cargar el módulo indicando que fue compilado para otra versión de Node (ABI/NODE_MODULE_VERSION).
   - Comprueba también el mínimo de Node declarado por `better-sqlite3`: reconstruir el módulo no hace compatible una versión de Node demasiado antigua. En particular, `better-sqlite3` 13 requiere Node `>=22`; Electron 34 incluye Node 20 y puede fallar dentro del código nativo sin un error JavaScript útil. Esta versión del proyecto usa Electron 45.3.2 (Node 24.22.2), donde se verificó la apertura de SQLite en memoria.
   - Para comprobar la versión embebida de Electron:
     ```powershell
     $env:ELECTRON_RUN_AS_NODE = "1"
     npx electron -p "process.version"
     Remove-Item Env:ELECTRON_RUN_AS_NODE
     ```
   - Asegúrate primero de que la versión embebida cumple los requisitos del paquete. Si solo hay un desajuste de ABI o falta el binario nativo, recompila para Electron:
     ```powershell
     npm run desktop:rebuild:native
     ```
   - Requiere herramientas de compilación nativas en Windows (p. ej. Visual Studio Build Tools con C++ y Python) según el entorno. Después, vuelve a probar `desktop:dev:real`.
   - Nota: recompilar para Electron puede afectar el uso con Node del sistema; si vuelves a usar `npm start`/pruebas con Node y aparece el mismo error, reinstala/recompila para Node (`npm rebuild better-sqlite3`).
   - Prueba aislada que no inicia WhatsApp ni Calendar:
     ```powershell
     $env:SQLITE_DATABASE_PATH = ":memory:"
     npx electron scripts/test-sqlite-electron.cjs
     Remove-Item Env:SQLITE_DATABASE_PATH
     ```

2. **Configuración y credenciales**
   - `negocio.json` válido (o `BUSINESS_CONFIG_PATH`) con `calendarId` correcto.
   - `.google_auth/client_secret.json` y tokens vigentes (`npm run calendar:auth` si faltan/expiraron). Errores de autorización deben verse en la tarjeta de Calendar/diagnóstico.
   - Primera vinculación de WhatsApp requiere escanear QR (la UI de Fase 3 lo muestra cuando el runtime emite el evento).

3. **Directorio de trabajo/rutas**
   - Ejecuta desde la raíz del proyecto para que los paths relativos por defecto apunten a los archivos esperados, o define `BUSINESS_CONFIG_PATH`/`SQLITE_DATABASE_PATH` según corresponda.

4. **Chromium/Puppeteer (whatsapp-web.js)**
   - Problemas de lanzamiento/cierre del navegador pueden impedir el inicio o dejar procesos huérfanos; revisa diagnóstico y cierra procesos residuales si aplica.
   - Al pulsar **Detener** o cerrar la app, el conector intenta cerrar el cliente/navegador de Puppeteer y la app espera la detención antes de salir para reducir ventanas/procesos de Chromium huérfanos. Si aun así quedan instancias abiertas (p. ej. por cierres forzados previos), ciérralas desde el Administrador de tareas antes de iniciar de nuevo.

5. **Autorización y seguridad operativa**
   - No ejecutes `desktop:dev:real` sin autorización explícita: usa WhatsApp y Google Calendar reales. No lo mezcles con `tests/whatsapp-web/message-test.ts` ni con otra instancia del runtime.

## Modo simulado
- `npm run desktop:dev`: valida UI, estados, QR simulado, acciones y diagnóstico/exportación sin servicios reales.
