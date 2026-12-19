import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { appendFileSync } from 'node:fs';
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
import { formatMigrationReport, migrateLegacyDesktopData, resolveDesktopAppPaths } from './desktop-paths.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const crashLogPath = path.join(process.cwd(), 'desktop-crash.log');
function logDesktopError(label: string, error: unknown): void {
  try {
    const detail =
      error instanceof Error ? (error.stack ?? error.message) : String(error);
    appendFileSync(
      crashLogPath,
      `[${new Date().toISOString()}] ${label}: ${detail}\n`,
      'utf8',
    );
  } catch {
    // No bloquear el cierre si no se puede escribir el log.
  }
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

const service = new DesktopRuntimeService({
  openExternal: (url) => shell.openExternal(url),
  getPaths: () => getDesktopPaths().paths,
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
    // Resolver rutas reales de userData y migrar datos legacy (copia, nunca mueve).
    cachedDesktopPaths = resolveDesktopAppPaths({
      userDataDir: app.getPath('userData'),
      cwd: process.cwd(),
      env: process.env,
    });
    try {
      const report = migrateLegacyDesktopData(cachedDesktopPaths);
      const copied = report.items.filter((item) => item.status === 'copied');
      const errors = report.items.filter((item) => item.status === 'error');
      if (copied.length > 0) {
        console.info(`[desktop] ${formatMigrationReport(report)}`);
      }
      for (const item of errors) {
        console.warn(`[desktop] No se pudo migrar ${item.key}: ${item.detail ?? 'error desconocido'}`);
      }
    } catch (error) {
      logDesktopError('migration', error);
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
    // Arranque automático al abrir la app (según decisión). En dev simulado por defecto.
    if (process.env.SERESTA_DESKTOP_NO_AUTOSTART !== '1') {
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
