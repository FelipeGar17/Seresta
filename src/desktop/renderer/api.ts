import type {
  ConfigLoadResult,
  ConfigStatus,
  ConfigValidationResult,
  DesktopStatusSnapshot,
  DiagnosticEvent,
  DiagnosticSnapshot,
  EnsureBarberCalendarsResult,
} from '../shared/ipc.js';

export type {
  ComponentState,
  ComponentStatus,
  ConfigStatus,
  DesktopStatusSnapshot,
  DiagnosticEvent,
  RuntimeUiState,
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
