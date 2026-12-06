import { createLocalRuntime } from '../../runtime/local-runtime.js';
import type { LocalRuntimeEvent } from '../../runtime/local-runtime.js';
import type {
  ComponentStatus,
  DesktopStatusSnapshot,
  DiagnosticEvent,
  DiagnosticSnapshot,
  RuntimeUiState,
} from '../shared/ipc.js';
import { DiagnosticsStore } from './diagnostics.js';
import { qrStringToDataUrl } from './qr.js';

type Listener = (status: DesktopStatusSnapshot) => void;
type RuntimeLike = { start(): Promise<void>; stop(reason?: string): Promise<void> };

function stoppedComponents(): DesktopStatusSnapshot['components'] {
  return {
    whatsapp: { state: 'idle', label: 'Detenido', detail: 'WhatsApp no está conectado.' },
    calendar: { state: 'idle', label: 'Sin verificar', detail: 'Google Calendar aún no se ha comprobado.' },
    inbox: { state: 'idle', label: 'En espera', detail: 'La bandeja se activará al iniciar.' },
  };
}

function isCalendarAuthProblem(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes('token') ||
    normalized.includes('oauth') ||
    normalized.includes('autoriz') ||
    normalized.includes('calendar:auth') ||
    normalized.includes('invalid_grant') ||
    normalized.includes('credencial')
  );
}

export class DesktopRuntimeService {
  private runtime: RuntimeLike | null = null;
  private starting = false;
  private stopping = false;
  private readonly listeners = new Set<Listener>();
  private readonly diagnostics = new DiagnosticsStore();
  private status: DesktopStatusSnapshot = {
    state: 'stopped',
    detail: 'Listo para iniciar.',
    components: stoppedComponents(),
  };

  onStatus(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getStatus(): DesktopStatusSnapshot {
    return this.status;
  }

  getDiagnostics(): DiagnosticSnapshot {
    return this.diagnostics.snapshot(this.status);
  }

  getDiagnosticEvents(): DiagnosticEvent[] {
    return this.diagnostics.list();
  }

  async start(): Promise<void> {
    if (this.runtime || this.starting) return;
    this.starting = true;
    this.update({
      state: 'starting',
      detail: 'Iniciando Seresta Local...',
      whatsappQrDataUrl: undefined,
      components: {
        whatsapp: { state: 'starting', label: 'Conectando', detail: 'Preparando la conexión de WhatsApp.' },
        calendar: { state: 'starting', label: 'Verificando', detail: 'Comprobando acceso a Google Calendar.' },
        inbox: { state: 'starting', label: 'Preparando', detail: 'La bandeja se recuperará cuando WhatsApp esté listo.' },
      },
    });
    this.diagnostics.add('info', 'Inicio solicitado.');

    try {
      if (process.env.SERESTA_DESKTOP_SIMULATE === '1') {
        await this.startSimulated();
        return;
      }
      await this.startReal();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.handleStartError(message);
      throw error;
    } finally {
      this.starting = false;
    }
  }

  async stop(reason = 'ui'): Promise<void> {
    if (this.stopping) return;
    this.stopping = true;
    try {
      const current = this.runtime;
      this.runtime = null;
      if (current) {
        await current.stop(reason);
      }
      this.diagnostics.add('info', 'Runtime detenido.');
      this.diagnostics.add(
        'info',
        'Si quedó alguna ventana de WhatsApp/Chromium abierta, ciérrala manualmente para evitar sesiones duplicadas.',
      );
      this.update({
        state: 'stopped',
        detail:
          'Detenido. Puedes iniciarlo cuando quieras. Si ves alguna ventana de WhatsApp abierta, ciérrala.',
        whatsappQrDataUrl: undefined,
        components: stoppedComponents(),
      });
    } finally {
      this.stopping = false;
    }
  }

  async retry(): Promise<void> {
    this.diagnostics.add('info', 'Reintento solicitado.');
    await this.stop('retry');
    await this.start();
  }

  async requestCalendarReauth(): Promise<void> {
    this.diagnostics.add('warning', 'Se solicitó reautorización de Google Calendar.');
    await this.stop('reauth-calendar');
    this.update({
      state: 'error',
      detail: 'Google Calendar necesita autorización.',
      whatsappQrDataUrl: undefined,
      components: {
        whatsapp: { state: 'idle', label: 'Detenido', detail: 'Se detuvo el runtime para reautorizar Calendar.' },
        calendar: {
          state: 'action-required',
          label: 'Reautorización requerida',
          detail:
            'Autoriza Google Calendar y vuelve a iniciar. En desarrollo: ejecuta "npm run calendar:auth". La autorización desde la app se habilitará en una fase posterior.',
          action: 'retry',
          actionLabel: 'Ya autoricé, reintentar',
        },
        inbox: { state: 'idle', label: 'En espera', detail: 'Se activará al iniciar correctamente.' },
      },
    });
  }

  private async startReal(): Promise<void> {
    const realRuntime = createLocalRuntime({
      paths: {
        businessConfigPath: process.env.BUSINESS_CONFIG_PATH ?? 'negocio.json',
        sqliteDatabasePath: process.env.SQLITE_DATABASE_PATH ?? 'data/appointments.sqlite',
      },
      onEvent: (event) => {
        void this.handleRuntimeEvent(event);
      },
    });
    this.runtime = realRuntime;
    await realRuntime.start();
  }

  private async startSimulated(): Promise<void> {
    let qrTimer: ReturnType<typeof setTimeout> | undefined;
    let readyTimer: ReturnType<typeof setTimeout> | undefined;
    const simulated: RuntimeLike = {
      start: async () => {
        qrTimer = setTimeout(() => {
          void this.handleRuntimeEvent({ type: 'qr', qr: 'seresta-local-simulated-link' } as LocalRuntimeEvent);
        }, 250);
        readyTimer = setTimeout(() => {
          void this.handleRuntimeEvent({ type: 'calendar-ok', calendarId: 'calendario@simulado' } as LocalRuntimeEvent);
          void this.handleRuntimeEvent({ type: 'ready' } as LocalRuntimeEvent);
          void this.handleRuntimeEvent({ type: 'started' } as LocalRuntimeEvent);
        }, 900);
      },
      stop: async () => {
        if (qrTimer) clearTimeout(qrTimer);
        if (readyTimer) clearTimeout(readyTimer);
        void this.handleRuntimeEvent({ type: 'stopped' } as LocalRuntimeEvent);
      },
    };
    this.runtime = simulated;
    this.diagnostics.add('info', 'Modo simulado activo (sin WhatsApp/Calendar reales).');
    await simulated.start();
  }

  private async handleRuntimeEvent(event: LocalRuntimeEvent): Promise<void> {
    switch (event.type) {
      case 'config-ok':
        this.diagnostics.add('info', 'Configuración del negocio validada.');
        this.update({
          ...this.status,
          businessName: event.businessName,
          detail: 'Configuración validada. Conectando servicios...',
          components: {
            ...this.status.components,
            calendar: { state: 'starting', label: 'Verificando', detail: 'Comprobando acceso a Google Calendar.' },
          },
        });
        break;
      case 'calendar-ok':
        this.diagnostics.add('info', 'Google Calendar verificado.');
        this.update({
          ...this.status,
          calendarId: event.calendarId,
          components: {
            ...this.status.components,
            calendar: { state: 'ok', label: 'Conectado', detail: 'Acceso al calendario verificado.' },
          },
        });
        break;
      case 'qr':
        await this.handleQr(event.qr);
        break;
      case 'ready':
        this.diagnostics.add('info', 'WhatsApp listo. Bandeja activa.');
        this.update({
          state: 'ready',
          detail: 'WhatsApp conectado. Seresta está atendiendo mensajes.',
          whatsappQrDataUrl: undefined,
          components: {
            ...this.status.components,
            whatsapp: { state: 'ok', label: 'Conectado', detail: 'Sesión vinculada y lista.' },
            inbox: { state: 'ok', label: 'Activa', detail: 'La bandeja está recuperada y procesando mensajes.' },
            calendar:
              this.status.components.calendar.state === 'ok'
                ? this.status.components.calendar
                : { state: 'ok', label: 'Disponible', detail: 'Calendario listo para consultar disponibilidad.' },
          },
        });
        break;
      case 'disconnected':
        this.diagnostics.add('warning', `WhatsApp desconectado: ${event.reason}`);
        this.update({
          state: 'disconnected',
          detail: 'WhatsApp se desconectó. Se intentará reconectar automáticamente.',
          whatsappQrDataUrl: undefined,
          components: {
            ...this.status.components,
            whatsapp: {
              state: 'warning',
              label: 'Reconectando',
              detail: `Conexión perdida. Reintento automático en curso.`,
              action: 'retry',
              actionLabel: 'Reintentar ahora',
            },
          },
        });
        break;
      case 'error':
        this.handleRuntimeError(event.error.message, event.fatal === true);
        break;
      case 'stopping':
        this.update({ ...this.status, detail: 'Deteniendo servicios...' });
        break;
      case 'stopped':
        // Si el usuario pidió detener, stop() ya actualiza el estado.
        if (!this.stopping && this.status.state !== 'stopped') {
          this.runtime = null;
          this.update({
            state: 'stopped',
            detail: 'El servicio se detuvo.',
            whatsappQrDataUrl: undefined,
            components: stoppedComponents(),
          });
        }
        break;
      case 'started':
      default:
        break;
    }
  }

  private async handleQr(qr: string): Promise<void> {
    try {
      const dataUrl = await qrStringToDataUrl(qr);
      this.diagnostics.add('info', 'Código QR disponible para vincular WhatsApp.');
      this.update({
        state: 'awaiting-whatsapp-link',
        detail: 'Escanea el código QR con WhatsApp para vincular la cuenta.',
        whatsappQrDataUrl: dataUrl,
        components: {
          ...this.status.components,
          whatsapp: {
            state: 'action-required',
            label: 'Vinculación pendiente',
            detail: 'Abre WhatsApp > Dispositivos vinculados y escanea el código.',
          },
          inbox: { state: 'starting', label: 'En espera', detail: 'Se activará cuando WhatsApp quede vinculado.' },
        },
      });
    } catch {
      this.diagnostics.add('error', 'No se pudo generar la imagen del código QR.');
      this.update({
        ...this.status,
        state: 'error',
        detail: 'No se pudo mostrar el código QR. Intenta reintentar.',
        components: {
          ...this.status.components,
          whatsapp: {
            state: 'error',
            label: 'Error al mostrar QR',
            detail: 'No fue posible generar la imagen del QR.',
            action: 'retry',
            actionLabel: 'Reintentar',
          },
        },
      });
    }
  }

  private handleRuntimeError(message: string, fatal: boolean): void {
    this.diagnostics.add(fatal ? 'error' : 'warning', fatal ? `Error fatal: ${message}` : `Aviso: ${message}`);
    if (isCalendarAuthProblem(message)) {
      this.update({
        state: fatal ? 'error' : this.status.state,
        detail: 'Hay un problema con la autorización de Google Calendar.',
        components: {
          ...this.status.components,
          calendar: {
            state: 'action-required',
            label: 'Requiere autorización',
            detail:
              'La autorización de Google Calendar falta, expiró o no es válida. Reautoriza y vuelve a iniciar.',
            action: 'reauthorize-calendar',
            actionLabel: 'Reautorizar',
          },
        },
      });
      return;
    }
    if (fatal) {
      this.runtime = null;
      this.update({
        state: 'error',
        detail: 'Ocurrió un error y el servicio necesita atención.',
        whatsappQrDataUrl: undefined,
        components: {
          ...this.status.components,
          whatsapp: {
            state: 'error',
            label: 'Error',
            detail: 'WhatsApp requiere intervención. Revisa el estado y reintenta.',
            action: 'retry',
            actionLabel: 'Reintentar',
          },
        },
      });
    }
  }

  private handleStartError(message: string): void {
    this.runtime = null;
    this.diagnostics.add('error', `No se pudo iniciar: ${message}`);
    const calendarProblem = isCalendarAuthProblem(message);
    this.update({
      state: 'error',
      detail: 'No se pudo iniciar Seresta Local. Revisa los detalles y vuelve a intentar.',
      whatsappQrDataUrl: undefined,
      components: {
        whatsapp: {
          state: 'idle',
          label: 'Sin iniciar',
          detail: calendarProblem ? 'No se inició porque faltó validar Calendar.' : 'No se pudo completar el inicio.',
          action: 'retry',
          actionLabel: 'Reintentar',
        },
        calendar: calendarProblem
          ? {
              state: 'action-required',
              label: 'Requiere autorización',
              detail:
                'Falta autorizar Google Calendar o la autorización no es válida. En desarrollo: "npm run calendar:auth".',
              action: 'reauthorize-calendar',
              actionLabel: 'Reautorizar',
            }
          : {
              state: 'error',
              label: 'Error al verificar',
              detail: 'No se pudo validar la configuración o el acceso a Calendar.',
              action: 'retry',
              actionLabel: 'Reintentar',
            },
        inbox: { state: 'idle', label: 'En espera', detail: 'Se activará cuando el inicio sea exitoso.' },
      },
    });
  }

  private update(next: DesktopStatusSnapshot): void {
    this.status = next;
    for (const listener of this.listeners) {
      listener(this.status);
    }
  }
}
