import { createLocalRuntime } from './runtime/local-runtime.js';

const main = async (): Promise<void> => {
  let shuttingDown = false;
  let runtime: ReturnType<typeof createLocalRuntime> | undefined;

  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal}: cerrando WhatsApp y SQLite...`);
    try {
      await runtime?.stop(signal);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.error(`Error al cerrar la aplicación: ${detail}`);
      process.exitCode = 1;
    }
  };

  runtime = createLocalRuntime({
    paths: {
      businessConfigPath: process.env.BUSINESS_CONFIG_PATH ?? 'negocio.json',
      sqliteDatabasePath: process.env.SQLITE_DATABASE_PATH ?? 'data/appointments.sqlite',
    },
    onEvent: (event) => {
      switch (event.type) {
        case 'config-ok':
          console.log(`Configuración del negocio validada: ${event.configPath}.`);
          break;
        case 'calendar-ok':
          console.log(`Google Calendar conectado: ${event.calendarId}.`);
          break;
        case 'started':
          console.log('Sistema iniciado. Esperando mensajes de WhatsApp.');
          break;
        case 'error':
          if (event.fatal) {
            console.error(`WhatsApp requiere intervención: ${event.error.message}`);
            process.exitCode = 1;
            void shutdown('WhatsApp desconectado');
          }
          break;
        default:
          break;
      }
    },
  });

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  try {
    await runtime.start();
  } catch (error) {
    try {
      await runtime.stop('inicio fallido');
    } catch (closeError) {
      const detail = closeError instanceof Error ? closeError.message : String(closeError);
      console.error(`No se pudo cerrar el runtime tras el fallo: ${detail}`);
    }
    throw error;
  }
};

main().catch((error: unknown) => {
  const detail = error instanceof Error ? error.message : String(error);
  console.error(`No se pudo iniciar el sistema de citas: ${detail}`);
  process.exitCode = 1;
});
