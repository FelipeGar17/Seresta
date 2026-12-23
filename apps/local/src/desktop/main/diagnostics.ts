import type {
  ComponentStatus,
  DesktopStatusSnapshot,
  DiagnosticEvent,
  DiagnosticSnapshot,
} from '../shared/ipc.js';
import { redactSensitiveText, type LogLevel } from './file-logger.js';

const MAX_EVENTS = 200;

export type DiagnosticLogWriter = (level: LogLevel, message: string) => void;

export class DiagnosticsStore {
  private readonly events: DiagnosticEvent[] = [];
  private readonly writeLog?: DiagnosticLogWriter;

  constructor(writeLog?: DiagnosticLogWriter) {
    this.writeLog = writeLog;
  }

  add(level: DiagnosticEvent['level'], message: string): void {
    const safeMessage = redactSensitiveText(message).slice(0, 300);
    this.events.unshift({
      time: new Date().toISOString(),
      level,
      message: safeMessage,
    });
    if (this.events.length > MAX_EVENTS) {
      this.events.length = MAX_EVENTS;
    }
    this.writeLog?.(level, safeMessage);
  }

  snapshot(status: DesktopStatusSnapshot): DiagnosticSnapshot {
    const safeStatus: Omit<DesktopStatusSnapshot, 'whatsappQrDataUrl'> = {
      state: status.state,
      detail: redactSensitiveText(status.detail),
      components: {
        whatsapp: this.sanitizeComponent(status.components.whatsapp),
        calendar: this.sanitizeComponent(status.components.calendar),
        inbox: this.sanitizeComponent(status.components.inbox),
      },
    };
    if (status.businessName) {
      safeStatus.businessName = redactSensitiveText(status.businessName);
    }
    // calendarId puede ser un correo/identificador: no se incluye en exportación.
    return {
      generatedAt: new Date().toISOString(),
      app: {
        name: 'Seresta Local',
        version: process.env.npm_package_version ?? '0.0.0',
        platform: `${process.platform} ${process.arch}`,
      },
      status: safeStatus,
      events: [...this.events],
    };
  }

  list(): DiagnosticEvent[] {
    return [...this.events];
  }

  private sanitizeComponent(component: ComponentStatus): ComponentStatus {
    return {
      ...component,
      label: redactSensitiveText(component.label),
      detail: redactSensitiveText(component.detail),
      ...(component.actionLabel
        ? { actionLabel: redactSensitiveText(component.actionLabel) }
        : {}),
    };
  }
}
