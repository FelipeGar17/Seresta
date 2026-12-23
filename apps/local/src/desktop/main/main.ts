import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IPC_CHANNELS } from '../shared/ipc.js';
import {
  GoogleCalendarConnector,
  checkBarberCalendars,
  createBarberCalendarInConfig,
  ensureBarberCalendarsInConfig,
  getGoogleCalendarWebUrl,
} from '../../connectors/google-calendar/google-calendar-connector.js';
import { resolveGoogleCalendarAuthPaths } from '../../connectors/google-calendar/google-calendar-auth.js';
import { createDesktopGoogleCalendarTokenStore } from './google-token-store.js';
import {
  getConfigStatus,
  loadConfigDraft,
  saveConfigDraft,
  validateConfigDraft,
} from './config-service.js';
import { DesktopRuntimeService } from './desktop-runtime-service.js';
import { resolveDesktopAppPaths } from './desktop-paths.js';
import { RotatingFileLogger } from './file-logger.js';
import {
  applyLegacyMigration,
  dismissLegacyMigration,
  getMigrationOffer,
} from './legacy-migration.js';
import {
  createLocalBackup,
  exportDataBackup,
  listLocalBackups,
  readBackupBundle,
  restoreDataBackup,
  BACKUP_FILE_SUFFIX,
} from './data-backup.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const fileLogger = new RotatingFileLogger({
  logsDir: () => getDesktopPaths().paths.logsDir,
});
function logDesktopError(label: string, error: unknown): void {
  fileLogger.error(label, error);
}

process.on('uncaughtException', (error) => {
  logDesktopError('uncaughtException', error);
});
process.on('unhandledRejection', (reason) => {
  logDesktopError('unhandledRejection', reason);
});

let mainWindow: BrowserWindow | null = null;
let cachedDesktopPaths: ReturnType<typeof resolveDesktopAppPaths> | null = null;

function getDesktopPaths(): ReturnType<typeof resolveDesktopAppPaths> {
  if (cachedDesktopPaths) return cachedDesktopPaths;
  const userDataDir = app.isReady()
    ? app.getPath('userData')
    : path.join(process.cwd(), '.seresta-desktop-dev');
  cachedDesktopPaths = resolveDesktopAppPaths({
    userDataDir,
    cwd: process.cwd(),
    env: process.env,
  });
  return cachedDesktopPaths;
}

function getConfigPath(): string {
  return getDesktopPaths().paths.businessConfigPath;
}

function getDatabasePath(): string {
  return getDesktopPaths().paths.sqliteDatabasePath;
}

function getBackupDir(): string {
  return path.join(getDesktopPaths().userDataDir, 'backups');
}

function requireConfigExists(): void {
  if (!existsSync(getConfigPath())) {
    throw new Error('Aún no hay configuración del negocio para respaldar.');
  }
}

const service = new DesktopRuntimeService({
  openExternal: (url) => shell.openExternal(url),
  getPaths: () => getDesktopPaths().paths,
  log: (level, message) => fileLogger.log(level, message),
});

async function createCalendarConnector(): Promise<GoogleCalendarConnector> {
  const authDir = getDesktopPaths().paths.googleAuthDir;
  const authPaths = resolveGoogleCalendarAuthPaths(authDir);
  const tokenStore = createDesktopGoogleCalendarTokenStore(authPaths);
  return GoogleCalendarConnector.create({ paths: authPaths, tokenStore });
}

function isAllowedExternal(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function createWindow(): void {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.seresta.local');
  }
  mainWindow = new BrowserWindow({
    width: 1040,
    height: 760,
    minWidth: 860,
    minHeight: 640,
    icon: path.join(__dirname, '../renderer/assets/seresta-app-icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternal(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const appUrl = mainWindow?.webContents.getURL();
    if (appUrl && url !== appUrl) {
      event.preventDefault();
      if (isAllowedExternal(url)) void shell.openExternal(url);
    }
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    logDesktopError('render-process-gone', details);
  });

  void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

service.onStatus((status) => {
  mainWindow?.webContents.send(IPC_CHANNELS.runtimeStatus, status);
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    // Resolver rutas reales de userData. La copia de datos legacy se ofrece
    // explícitamente al usuario en la UI; aquí solo se detecta.
    cachedDesktopPaths = resolveDesktopAppPaths({
      userDataDir: app.getPath('userData'),
      cwd: process.cwd(),
      env: process.env,
    });
    let hasPendingMigration = false;
    try {
      const offer = getMigrationOffer(cachedDesktopPaths);
      hasPendingMigration = offer.status === 'pending';
      if (hasPendingMigration) {
        const keys = offer.items.map((item) => item.key).join(', ');
        fileLogger.log('info', `Migración de datos legacy pendiente de confirmación: ${keys}.`);
      }
    } catch (error) {
      logDesktopError('migration-detect', error);
    }

    ipcMain.handle(IPC_CHANNELS.runtimeStart, async () => {
      await service.start();
    });
    ipcMain.handle(IPC_CHANNELS.runtimeStop, async () => {
      await service.stop('ui');
    });
    ipcMain.handle(IPC_CHANNELS.runtimeRetry, async () => {
      await service.retry();
    });
    ipcMain.handle(IPC_CHANNELS.runtimeGetStatus, async () => service.getStatus());
    ipcMain.handle(IPC_CHANNELS.runtimeRequestReauth, async () => {
      await service.requestCalendarReauth();
    });
    ipcMain.handle(IPC_CHANNELS.googleConnect, async () => {
      await service.connectGoogleCalendar();
    });
    ipcMain.handle(IPC_CHANNELS.googleDisconnect, async () => {
      await service.disconnectGoogleCalendar();
    });
    ipcMain.handle(IPC_CHANNELS.googleGetAuthStatus, async () => {
      return service.getCalendarAuthStatus();
    });
    ipcMain.handle(IPC_CHANNELS.googleListCalendars, async () => {
      const connector = await createCalendarConnector();
      return connector.listCalendars();
    });
    ipcMain.handle(IPC_CHANNELS.googleCreateCalendar, async (_event, input: unknown) => {
      const value = (input ?? {}) as { summary?: unknown; timeZone?: unknown };
      const summary = typeof value.summary === 'string' ? value.summary.trim() : '';
      const timeZone = typeof value.timeZone === 'string' ? value.timeZone.trim() : '';
      if (!summary) throw new Error('El nombre del calendario es requerido.');
      const connector = await createCalendarConnector();
      const created = await connector.createSecondaryCalendar(summary, timeZone || 'UTC');
      return { id: created.id, calendarUrl: getGoogleCalendarWebUrl(created.id) };
    });
    ipcMain.handle(IPC_CHANNELS.googleGetCalendar, async (_event, calendarId: unknown) => {
      if (typeof calendarId !== 'string' || !calendarId.trim()) {
        throw new Error('calendarId es requerido.');
      }
      const connector = await createCalendarConnector();
      return connector.getCalendarMetadata(calendarId.trim());
    });
    ipcMain.handle(IPC_CHANNELS.googleRenameCalendar, async (_event, input: unknown) => {
      const value = (input ?? {}) as { calendarId?: unknown; summary?: unknown };
      const calendarId = typeof value.calendarId === 'string' ? value.calendarId.trim() : '';
      const summary = typeof value.summary === 'string' ? value.summary.trim() : '';
      if (!calendarId) throw new Error('calendarId es requerido.');
      if (!summary) throw new Error('El nombre del calendario es requerido.');
      const connector = await createCalendarConnector();
      await connector.renameCalendar(calendarId, summary);
      return { ok: true as const };
    });
    ipcMain.handle(IPC_CHANNELS.googleDeleteCalendar, async (_event, input: unknown) => {
      const value = (input ?? {}) as { calendarId?: unknown; confirmCalendarId?: unknown };
      const calendarId = typeof value.calendarId === 'string' ? value.calendarId.trim() : '';
      const confirmCalendarId = typeof value.confirmCalendarId === 'string' ? value.confirmCalendarId.trim() : '';
      if (!calendarId) throw new Error('calendarId es requerido.');
      if (confirmCalendarId !== calendarId) {
        throw new Error('La confirmación no coincide con el calendario a eliminar.');
      }
      const connector = await createCalendarConnector();
      const meta = await connector.getCalendarMetadata(calendarId);
      if (meta?.primary) {
        throw new Error('No se puede eliminar el calendario principal de la cuenta.');
      }
      await connector.deleteCalendar(calendarId);
      return { ok: true as const };
    });
    ipcMain.handle(IPC_CHANNELS.configLinkBarberCalendar, async (_event, input: unknown) => {
      const value = (input ?? {}) as { barberId?: unknown; calendarId?: unknown };
      const barberId = typeof value.barberId === 'string' ? value.barberId.trim() : '';
      const calendarId = typeof value.calendarId === 'string' ? value.calendarId.trim() : '';
      if (!barberId) throw new Error('barberId es requerido.');
      if (!calendarId) throw new Error('calendarId es requerido.');

      const connector = await createCalendarConnector();
      const metadata = await connector.getCalendarMetadata(calendarId);
      if (!metadata) {
        throw new Error(
          'Google ya no encuentra ese calendario. Actualiza la lista y elige otro, o crea uno nuevo para este barbero.',
        );
      }

      const loaded = await loadConfigDraft(getConfigPath());
      if (!loaded.exists || !loaded.config || typeof loaded.config !== 'object') {
        throw new Error('No hay configuración para actualizar.');
      }
      const config = { ...(loaded.config as unknown as Record<string, unknown>) };
      const barbers: Array<Record<string, unknown>> = Array.isArray(config.barberos)
        ? config.barberos.filter(
            (item): item is Record<string, unknown> =>
              typeof item === 'object' && item !== null && !Array.isArray(item),
          )
        : [];
      const idx = barbers.findIndex((b) => b.id === barberId);
      if (idx < 0) throw new Error(`No se encontró el barbero "${barberId}".`);
      const current = { ...barbers[idx] };
      const previousBarberCalId =
        typeof current.calendarId === 'string' ? current.calendarId.trim() : '';
      current.calendarId = calendarId;
      current.calendarUrl = getGoogleCalendarWebUrl(calendarId);
      barbers[idx] = current;
      config.barberos = barbers;

      const rootCalId = typeof config.calendarId === 'string' ? config.calendarId.trim() : '';
      if (!rootCalId || rootCalId === 'pending-calendar' || (previousBarberCalId && rootCalId === previousBarberCalId)) {
        config.calendarId = calendarId;
      }

      const result = await saveConfigDraft(getConfigPath(), config);
      if (!result.valid) {
        throw new Error(result.error ?? 'No se pudo guardar la configuración.');
      }
      return { ok: true as const, calendarId, calendarUrl: getGoogleCalendarWebUrl(calendarId) };
    });
    ipcMain.handle(IPC_CHANNELS.calendarVerify, async () => {
      const loaded = await loadConfigDraft(getConfigPath());
      const checkedAt = new Date().toISOString();
      if (!loaded.exists || !loaded.config) return { checkedAt, items: [] };
      const connector = await createCalendarConnector();
      const items = await checkBarberCalendars(connector, loaded.config);
      return { checkedAt, items };
    });
    ipcMain.handle(IPC_CHANNELS.calendarCreateForBarber, async (_event, input: unknown) => {
      const value = (input ?? {}) as { barberId?: unknown };
      const barberId = typeof value.barberId === 'string' ? value.barberId.trim() : '';
      if (!barberId) throw new Error('barberId es requerido.');
      const loaded = await loadConfigDraft(getConfigPath());
      if (!loaded.exists || !loaded.config) {
        throw new Error('No hay configuración para actualizar.');
      }
      const connector = await createCalendarConnector();
      const result = await createBarberCalendarInConfig(connector, loaded.config, barberId);
      const saved = await saveConfigDraft(getConfigPath(), result.config);
      if (!saved.valid) {
        throw new Error(saved.error ?? 'No se pudo guardar la configuración.');
      }
      return {
        ok: true as const,
        barberId,
        calendarId: result.calendarId,
        calendarUrl: result.calendarUrl,
        shared: result.shared,
        ...(result.shareError ? { shareError: result.shareError } : {}),
      };
    });
    ipcMain.handle(IPC_CHANNELS.migrationGetOffer, async () => {
      return getMigrationOffer(getDesktopPaths());
    });
    ipcMain.handle(IPC_CHANNELS.migrationApply, async () => {
      const result = applyLegacyMigration(getDesktopPaths());
      if (result.ok) {
        const summary =
          result.items.length > 0
            ? `Datos legacy copiados: ${result.items.map((item) => item.key).join(', ')}.`
            : 'No había datos legacy pendientes por copiar.';
        fileLogger.log('info', summary);
      } else {
        fileLogger.log('warning', result.error ?? 'La migración de datos legacy tuvo errores.');
      }
      return result;
    });
    ipcMain.handle(IPC_CHANNELS.migrationDismiss, async () => {
      const offer = dismissLegacyMigration(getDesktopPaths());
      fileLogger.log('info', 'El usuario eligió no copiar los datos legacy.');
      return offer;
    });

    ipcMain.handle(IPC_CHANNELS.backupList, async () => ({
      files: await listLocalBackups(getBackupDir()),
    }));
    ipcMain.handle(IPC_CHANNELS.backupCreateLocal, async () => {
      requireConfigExists();
      const outputPath = await createLocalBackup({
        configPath: getConfigPath(),
        databasePath: getDatabasePath(),
        backupDir: getBackupDir(),
        prefix: 'manual',
      });
      fileLogger.log('info', `Copia local creada: ${path.basename(outputPath)}.`);
      return { created: true as const, fileName: path.basename(outputPath) };
    });
    ipcMain.handle(IPC_CHANNELS.backupExport, async () => {
      requireConfigExists();
      const defaultName = `seresta-copia-${new Date().toISOString().replace(/[:.]/g, '-')}.seresta-backup.json`;
      const options = {
        title: 'Exportar copia de seguridad',
        defaultPath: defaultName,
        filters: [{ name: 'Copia de Seresta', extensions: ['json'] }],
      };
      const result = mainWindow
        ? await dialog.showSaveDialog(mainWindow, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) {
        return { saved: false as const };
      }
      await exportDataBackup({
        configPath: getConfigPath(),
        databasePath: getDatabasePath(),
        outputPath: result.filePath,
      });
      const fileName = path.basename(result.filePath);
      fileLogger.log('info', `Copia de seguridad exportada: ${fileName}.`);
      return { saved: true as const, fileName };
    });
    ipcMain.handle(IPC_CHANNELS.backupRestore, async (_event, input: unknown) => {
      let bundlePath: string | undefined;
      const value = (input ?? {}) as { fileName?: unknown };
      if (typeof value.fileName === 'string' && value.fileName.trim()) {
        const fileName = value.fileName.trim();
        if (
          path.basename(fileName) !== fileName ||
          !fileName.endsWith(BACKUP_FILE_SUFFIX)
        ) {
          throw new Error('La copia local seleccionada no es válida.');
        }
        bundlePath = path.join(getBackupDir(), fileName);
        if (!existsSync(bundlePath)) {
          throw new Error('La copia local ya no existe. Actualiza la lista e intenta de nuevo.');
        }
      } else {
        const options = {
          title: 'Restaurar copia de seguridad',
          properties: ['openFile' as const],
          filters: [{ name: 'Copia de Seresta', extensions: ['json'] }],
        };
        const picked = mainWindow
          ? await dialog.showOpenDialog(mainWindow, options)
          : await dialog.showOpenDialog(options);
        if (picked.canceled || !picked.filePaths[0]) {
          return { restored: false as const, restoredDatabase: false };
        }
        bundlePath = picked.filePaths[0];
      }

      // Validar el paquete antes de detener el runtime.
      await readBackupBundle(bundlePath);
      await service.stop('restore');
      const restored = await restoreDataBackup({
        bundlePath,
        configPath: getConfigPath(),
        databasePath: getDatabasePath(),
        backupDir: getBackupDir(),
      });
      const fileName = path.basename(bundlePath);
      fileLogger.log('info', `Copia de seguridad restaurada: ${fileName}.`);
      return {
        restored: true as const,
        fileName,
        ...(restored.safetyBackupPath
          ? { safetyBackupFile: path.basename(restored.safetyBackupPath) }
          : {}),
        restoredDatabase: Boolean(restored.restoredDatabasePath),
      };
    });

    ipcMain.handle(IPC_CHANNELS.diagnosticsGet, async () => ({
      snapshot: service.getDiagnostics(),
      events: service.getDiagnosticEvents(),
    }));
    ipcMain.handle(IPC_CHANNELS.diagnosticsExport, async () => {
      const snapshot = service.getDiagnostics();
      const defaultName = `seresta-diagnostico-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      const options = {
        title: 'Exportar diagnóstico',
        defaultPath: defaultName,
        filters: [{ name: 'Diagnóstico JSON', extensions: ['json'] }],
      };
      const result = mainWindow
        ? await dialog.showSaveDialog(mainWindow, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) {
        return { saved: false as const };
      }
      await writeFile(result.filePath, JSON.stringify(snapshot, null, 2), 'utf8');
      return { saved: true as const, filePath: path.basename(result.filePath) };
    });

    ipcMain.handle(IPC_CHANNELS.configGetStatus, async () =>
      getConfigStatus(getConfigPath()),
    );
    ipcMain.handle(IPC_CHANNELS.configLoad, async () => loadConfigDraft(getConfigPath()));
    ipcMain.handle(IPC_CHANNELS.configValidate, async (_event, input: unknown) =>
      validateConfigDraft(input),
    );
    ipcMain.handle(IPC_CHANNELS.configSave, async (_event, input: unknown) =>
      saveConfigDraft(getConfigPath(), input),
    );

    ipcMain.handle(IPC_CHANNELS.configEnsureBarberCalendars, async () => {
      try {
        const loaded = await loadConfigDraft(getConfigPath());
        if (!loaded.exists || !loaded.config) {
          return { ok: false, updated: false, createdCount: 0, errors: [], error: 'No hay configuración para actualizar.' };
        }
        const connector = await createCalendarConnector();
        const result = await ensureBarberCalendarsInConfig(connector, loaded.config);
        if (result.updated) {
          const saved = await saveConfigDraft(getConfigPath(), result.config);
          if (!saved.valid) {
            return { ok: false, updated: false, createdCount: 0, errors: [], error: saved.error ?? 'No se pudo guardar la configuración actualizada.' };
          }
        }
        return {
          ok: result.errors.length === 0,
          updated: result.updated,
          createdCount: result.created.length,
          errors: result.errors,
          ...(result.errors.length > 0 ? { error: 'Algunos calendarios no se pudieron crear o compartir.' } : {}),
        };
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        const authHint = /insufficient|permission|scope|unauthorized|401|403|token|calendar:auth/i.test(detail)
          ? ' Es posible que debas reautorizar Google Calendar con permisos para crear calendarios (npm run calendar:auth).'
          : '';
        return { ok: false, updated: false, createdCount: 0, errors: [], error: `${detail}${authHint}` };
      }
    });

    createWindow();
    // Arranque automático al abrir la app (según decisión). En dev simulado por
    // defecto. Si hay datos legacy por confirmar, esperar la decisión del usuario.
    if (process.env.SERESTA_DESKTOP_NO_AUTOSTART !== '1' && !hasPendingMigration) {
      void service.start().catch(() => undefined);
    }
  });

  app.on('child-process-gone', (_event, details) => {
    logDesktopError('child-process-gone', details);
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  let quitting = false;
  app.on('before-quit', (event) => {
    if (quitting) return;
    // Asegura que WhatsApp/Puppeteer se cierren antes de salir para no dejar
    // ventanas o procesos de Chromium abiertos.
    event.preventDefault();
    quitting = true;
    void service
      .stop('quit')
      .catch((error: unknown) => {
        logDesktopError('stop-on-quit', error);
      })
      .finally(() => {
        app.quit();
      });
  });
}
