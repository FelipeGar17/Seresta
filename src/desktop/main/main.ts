import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { appendFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IPC_CHANNELS } from '../shared/ipc.js';
import { GoogleCalendarConnector, ensureBarberCalendarsInConfig } from '../../connectors/google-calendar/google-calendar-connector.js';
import {
  getConfigStatus,
  loadConfigDraft,
  saveConfigDraft,
  validateConfigDraft,
} from './config-service.js';
import { DesktopRuntimeService } from './desktop-runtime-service.js';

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
const service = new DesktopRuntimeService({
  openExternal: (url) => shell.openExternal(url),
  getPaths: () => ({
    businessConfigPath: process.env.BUSINESS_CONFIG_PATH ?? 'negocio.json',
    sqliteDatabasePath: process.env.SQLITE_DATABASE_PATH ?? 'data/appointments.sqlite',
  }),
});

function getConfigPath(): string {
  return process.env.BUSINESS_CONFIG_PATH ?? 'negocio.json';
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
  mainWindow = new BrowserWindow({
    width: 1040,
    height: 760,
    minWidth: 860,
    minHeight: 640,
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
        const connector = await GoogleCalendarConnector.create();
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
