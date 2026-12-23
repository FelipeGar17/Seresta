import type {
  BackupExportResult,
  BackupListResult,
  BackupLocalResult,
  BackupRestoreResult,
  CalendarCheckResult,
  ConfigLoadResult,
  ConfigStatus,
  ConfigValidationResult,
  CreateBarberCalendarResult,
  CreateGoogleCalendarResult,
  DesktopStatusSnapshot,
  DiagnosticEvent,
  DiagnosticSnapshot,
  EnsureBarberCalendarsResult,
  GoogleCalendarListItemDto,
  MigrationApplyResult,
  MigrationOffer,
} from '../shared/ipc.js';

export type {
  BackupExportResult,
  BackupFileSummary,
  BackupKind,
  BackupListResult,
  BackupLocalResult,
  BackupRestoreResult,
  CalendarCheckItem,
  CalendarCheckState,
  ComponentState,
  ComponentStatus,
  ConfigStatus,
  DesktopStatusSnapshot,
  DiagnosticEvent,
  MigrationApplyResult,
  MigrationItemKey,
  MigrationItemSummary,
  MigrationOffer,
  MigrationOfferStatus,
  RuntimeUiState,
  GoogleCalendarListItemDto,
} from '../shared/ipc.js';

/** API expuesta por `preload.cjs` mediante `contextBridge` (lista blanca de IPC). */
export interface SerestaApi {
  startRuntime(): Promise<void>;
  stopRuntime(): Promise<void>;
  retryRuntime(): Promise<void>;
  requestCalendarReauth(): Promise<void>;
  getStatus(): Promise<DesktopStatusSnapshot>;
  getDiagnostics(): Promise<{ snapshot: DiagnosticSnapshot; events: DiagnosticEvent[] }>;
  exportDiagnostics(): Promise<{ saved: boolean; filePath?: string }>;
  getConfigStatus(): Promise<ConfigStatus>;
  loadConfig(): Promise<ConfigLoadResult>;
  validateConfig(input: unknown): Promise<ConfigValidationResult>;
  saveConfig(input: unknown): Promise<ConfigValidationResult>;
  ensureBarberCalendars(): Promise<EnsureBarberCalendarsResult>;
  connectGoogle(): Promise<void>;
  disconnectGoogle(): Promise<void>;
  getGoogleAuthStatus(): Promise<{ connected: boolean; tokenPath: string; hasRefreshToken: boolean }>;
  listGoogleCalendars(): Promise<GoogleCalendarListItemDto[]>;
  createGoogleCalendar(input: { summary: string; timeZone?: string }): Promise<CreateGoogleCalendarResult>;
  getGoogleCalendar(calendarId: string): Promise<GoogleCalendarListItemDto | null>;
  renameGoogleCalendar(input: { calendarId: string; summary: string }): Promise<{ ok: boolean }>;
  deleteGoogleCalendar(input: { calendarId: string; confirmCalendarId: string }): Promise<{ ok: boolean }>;
  linkBarberCalendar(input: { barberId: string; calendarId: string }): Promise<{ ok: boolean; calendarId: string; calendarUrl: string }>;
  verifyBarberCalendars(): Promise<CalendarCheckResult>;
  createBarberCalendar(input: { barberId: string }): Promise<CreateBarberCalendarResult>;
  getMigrationOffer(): Promise<MigrationOffer>;
  applyMigration(): Promise<MigrationApplyResult>;
  dismissMigration(): Promise<MigrationOffer>;
  listBackups(): Promise<BackupListResult>;
  createLocalBackup(): Promise<BackupLocalResult>;
  exportBackup(): Promise<BackupExportResult>;
  restoreBackup(input?: { fileName?: string }): Promise<BackupRestoreResult>;
  onStatus(callback: (status: DesktopStatusSnapshot) => void): () => void;
  onRuntimeEvent(callback: (event: { type: string; [key: string]: unknown }) => void): () => void;
}

declare global {
  interface Window {
    seresta: SerestaApi;
  }
}

export const api: SerestaApi = window.seresta;

/** Convierte un error desconocido en un texto legible para la persona. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    // Electron antepone "Error invoking remote method '...':" a los errores IPC.
    return error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  }
  return String(error);
}
