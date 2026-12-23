export const IPC_CHANNELS = {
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
} as const;

export type RuntimeUiState =
  | 'stopped'
  | 'starting'
  | 'awaiting-whatsapp-link'
  | 'ready'
  | 'disconnected'
  | 'error';

export type ComponentState = 'idle' | 'starting' | 'ok' | 'warning' | 'error' | 'action-required';

export interface ComponentStatus {
  state: ComponentState;
  label: string;
  detail: string;
  action?: 'retry' | 'reauthorize-calendar' | 'open-barbers';
  actionLabel?: string;
}

export interface DesktopStatusSnapshot {
  state: RuntimeUiState;
  detail: string;
  whatsappQrDataUrl?: string;
  components: {
    whatsapp: ComponentStatus;
    calendar: ComponentStatus;
    inbox: ComponentStatus;
  };
  businessName?: string;
  calendarId?: string;
  missingCalendars?: MissingCalendarSummary[];
}

export interface MissingCalendarSummary {
  calendarId?: string;
  barberId?: string;
  barberName?: string;
  status?: number;
  reason?: string;
}

export interface DiagnosticEvent {
  time: string;
  level: 'info' | 'warning' | 'error';
  message: string;
}

export interface DiagnosticSnapshot {
  generatedAt: string;
  app: { name: string; version: string; platform: string };
  status: Omit<DesktopStatusSnapshot, 'whatsappQrDataUrl'>;
  events: DiagnosticEvent[];
}

export interface ConfigStatus {
  path: string;
  exists: boolean;
  valid: boolean;
  businessName?: string;
  error?: string;
}

export interface ConfigLoadResult {
  exists: boolean;
  config?: unknown;
  error?: string;
}

export interface ConfigValidationResult {
  valid: boolean;
  error?: string;
  field?: string;
}

export interface EnsureBarberCalendarsResult {
  ok: boolean;
  updated: boolean;
  createdCount: number;
  errors: Array<{ barberId: string; message: string }>;
  error?: string;
}

export interface GoogleCalendarListItemDto {
  id: string;
  summary: string;
  primary: boolean;
  accessRole?: string;
  timeZone?: string;
}

export interface CreateGoogleCalendarInput {
  summary: string;
  timeZone?: string;
}

export interface CreateGoogleCalendarResult {
  id: string;
  calendarUrl: string;
}

export interface RenameGoogleCalendarInput {
  calendarId: string;
  summary: string;
}

export interface DeleteGoogleCalendarInput {
  calendarId: string;
  confirmCalendarId: string;
}

export interface LinkBarberCalendarInput {
  barberId: string;
  calendarId: string;
}

export type CalendarCheckState = 'ok' | 'missing' | 'forbidden' | 'error' | 'unlinked';

export interface CalendarCheckItem {
  barberId: string;
  barberName: string;
  calendarId: string;
  state: CalendarCheckState;
  message?: string;
}

export interface CalendarCheckResult {
  checkedAt: string;
  items: CalendarCheckItem[];
}

export interface CreateBarberCalendarInput {
  barberId: string;
}

export interface CreateBarberCalendarResult {
  ok: boolean;
  barberId: string;
  calendarId?: string;
  calendarUrl?: string;
  shared?: boolean;
  shareError?: string;
  error?: string;
}

/** Categorías que la migración legacy puede copiar a userData. */
export type MigrationItemKey =
  | 'businessConfigPath'
  | 'sqliteDatabasePath'
  | 'whatsappAuthDataPath'
  | 'googleAuthDir';

export interface MigrationItemSummary {
  key: MigrationItemKey;
  kind: 'file' | 'directory';
  /** Cantidad de archivos; en un archivo individual es 1. */
  fileCount: number;
  sizeBytes: number;
}

export type MigrationOfferStatus = 'none' | 'pending' | 'dismissed' | 'completed';

export interface MigrationOffer {
  status: MigrationOfferStatus;
  items: MigrationItemSummary[];
  updatedAt?: string;
}

export interface MigrationApplyResult {
  ok: boolean;
  items: MigrationItemSummary[];
  updatedAt?: string;
  error?: string;
}

export type BackupKind = 'manual' | 'pre-update' | 'pre-restore' | 'other';

export interface BackupFileSummary {
  /** Nombre de archivo sin ruta completa. */
  name: string;
  kind: BackupKind;
  sizeBytes: number;
  modifiedAt: string;
}

export interface BackupListResult {
  files: BackupFileSummary[];
}

export interface BackupLocalResult {
  created: boolean;
  fileName?: string;
}

export interface BackupExportResult {
  saved: boolean;
  fileName?: string;
}

export interface BackupRestoreResult {
  restored: boolean;
  fileName?: string;
  safetyBackupFile?: string;
  restoredDatabase: boolean;
}
