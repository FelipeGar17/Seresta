const { contextBridge, ipcRenderer } = require('electron');

const IPC_CHANNELS = {
  runtimeStart: 'runtime:start',
  runtimeStop: 'runtime:stop',
  runtimeRetry: 'runtime:retry',
  runtimeGetStatus: 'runtime:get-status',
  runtimeStatus: 'runtime:status',
  runtimeEvent: 'runtime:event',
  runtimeRequestReauth: 'runtime:request-reauth',
  diagnosticsExport: 'diagnostics:export',
  diagnosticsGet: 'diagnostics:get',
  configGetStatus: 'config:get-status',
  configLoad: 'config:load',
  configValidate: 'config:validate',
  configSave: 'config:save',
  configEnsureBarberCalendars: 'config:ensure-barber-calendars',
  googleConnect: 'google:connect',
  googleDisconnect: 'google:disconnect',
  googleGetAuthStatus: 'google:get-auth-status',
  googleListCalendars: 'google:list-calendars',
  googleCreateCalendar: 'google:create-calendar',
  googleGetCalendar: 'google:get-calendar',
  googleRenameCalendar: 'google:rename-calendar',
  googleDeleteCalendar: 'google:delete-calendar',
  configLinkBarberCalendar: 'config:link-barber-calendar',
  calendarVerify: 'calendar:verify',
  calendarCreateForBarber: 'calendar:create-for-barber',
  migrationGetOffer: 'migration:get-offer',
  migrationApply: 'migration:apply',
  migrationDismiss: 'migration:dismiss',
  backupList: 'backup:list',
  backupCreateLocal: 'backup:create-local',
  backupExport: 'backup:export',
  backupRestore: 'backup:restore',
};

contextBridge.exposeInMainWorld('seresta', {
  startRuntime: () => ipcRenderer.invoke(IPC_CHANNELS.runtimeStart),
  stopRuntime: () => ipcRenderer.invoke(IPC_CHANNELS.runtimeStop),
  retryRuntime: () => ipcRenderer.invoke(IPC_CHANNELS.runtimeRetry),
  requestCalendarReauth: () => ipcRenderer.invoke(IPC_CHANNELS.runtimeRequestReauth),
  getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.runtimeGetStatus),
  getDiagnostics: () => ipcRenderer.invoke(IPC_CHANNELS.diagnosticsGet),
  exportDiagnostics: () => ipcRenderer.invoke(IPC_CHANNELS.diagnosticsExport),
  getConfigStatus: () => ipcRenderer.invoke(IPC_CHANNELS.configGetStatus),
  loadConfig: () => ipcRenderer.invoke(IPC_CHANNELS.configLoad),
  validateConfig: (input) => ipcRenderer.invoke(IPC_CHANNELS.configValidate, input),
  saveConfig: (input) => ipcRenderer.invoke(IPC_CHANNELS.configSave, input),
  ensureBarberCalendars: () => ipcRenderer.invoke(IPC_CHANNELS.configEnsureBarberCalendars),
  connectGoogle: () => ipcRenderer.invoke(IPC_CHANNELS.googleConnect),
  disconnectGoogle: () => ipcRenderer.invoke(IPC_CHANNELS.googleDisconnect),
  getGoogleAuthStatus: () => ipcRenderer.invoke(IPC_CHANNELS.googleGetAuthStatus),
  listGoogleCalendars: () => ipcRenderer.invoke(IPC_CHANNELS.googleListCalendars),
  createGoogleCalendar: (input) => ipcRenderer.invoke(IPC_CHANNELS.googleCreateCalendar, input),
  getGoogleCalendar: (calendarId) => ipcRenderer.invoke(IPC_CHANNELS.googleGetCalendar, calendarId),
  renameGoogleCalendar: (input) => ipcRenderer.invoke(IPC_CHANNELS.googleRenameCalendar, input),
  deleteGoogleCalendar: (input) => ipcRenderer.invoke(IPC_CHANNELS.googleDeleteCalendar, input),
  linkBarberCalendar: (input) => ipcRenderer.invoke(IPC_CHANNELS.configLinkBarberCalendar, input),
  verifyBarberCalendars: () => ipcRenderer.invoke(IPC_CHANNELS.calendarVerify),
  createBarberCalendar: (input) => ipcRenderer.invoke(IPC_CHANNELS.calendarCreateForBarber, input),
  getMigrationOffer: () => ipcRenderer.invoke(IPC_CHANNELS.migrationGetOffer),
  applyMigration: () => ipcRenderer.invoke(IPC_CHANNELS.migrationApply),
  dismissMigration: () => ipcRenderer.invoke(IPC_CHANNELS.migrationDismiss),
  listBackups: () => ipcRenderer.invoke(IPC_CHANNELS.backupList),
  createLocalBackup: () => ipcRenderer.invoke(IPC_CHANNELS.backupCreateLocal),
  exportBackup: () => ipcRenderer.invoke(IPC_CHANNELS.backupExport),
  restoreBackup: (input) => ipcRenderer.invoke(IPC_CHANNELS.backupRestore, input),
  onStatus: (callback) => {
    const listener = (_event, status) => callback(status);
    ipcRenderer.on(IPC_CHANNELS.runtimeStatus, listener);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.runtimeStatus, listener);
  },
  onRuntimeEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on(IPC_CHANNELS.runtimeEvent, listener);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.runtimeEvent, listener);
  },
});
