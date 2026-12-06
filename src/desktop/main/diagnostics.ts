import type {
  ComponentStatus,
  DesktopStatusSnapshot,
  DiagnosticEvent,
  DiagnosticSnapshot,
} from '../shared/ipc.js';

const MAX_EVENTS = 200;

function redactSensitive(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[correo]')
    .replace(/\b\d{8,}\b/g, '[número]')
    .replace(/[A-Z]:\\Users\\[^\\\s]+/gi, '[ruta-usuario]')
    .replace(/\/(?:home|Users)\/[^\/\s]+/g, '[ruta-usuario]');
}

export class DiagnosticsStore {
  private readonly events: DiagnosticEvent[] = [];

  add(level: DiagnosticEvent['level'], message: string): void {
    const safeMessage = redactSensitive(message).slice(0, 300);
    this.events.unshift({
      time: new Date().toISOString(),
      level,
      message: safeMessage,
    });
    if (this.events.length > MAX_EVENTS) {
      this.events.length = MAX_EVENTS;
    }
  }

  snapshot(status: DesktopStatusSnapshot): DiagnosticSnapshot {
    const safeStatus: Omit<DesktopStatusSnapshot, 'whatsappQrDataUrl'> = {
      state: status.state,
      detail: redactSensitive(status.detail),
      components: {
        whatsapp: this.sanitizeComponent(status.components.whatsapp),
        calendar: this.sanitizeComponent(status.components.calendar),
        inbox: this.sanitizeComponent(status.components.inbox),
      },
    };
    if (status.businessName) {
      safeStatus.businessName = redactSensitive(status.businessName);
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
      label: redactSensitive(component.label),
      detail: redactSensitive(component.detail),
      ...(component.actionLabel
        ? { actionLabel: redactSensitive(component.actionLabel) }
        : {}),
    };
  }
}
