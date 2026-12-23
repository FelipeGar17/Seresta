import { existsSync } from 'node:fs';
import { loadBusinessConfig } from '../../../../../packages/core/src/config/load-config.js';
import { createLocalRuntime } from '../../runtime/local-runtime.js';
import type { LocalRuntimeEvent } from '../../runtime/local-runtime.js';
import type { AppPaths } from '../../runtime/app-paths.js';
import { resolveAppPaths } from '../../runtime/app-paths.js';
import type {
  ComponentStatus,
  DesktopStatusSnapshot,
  DiagnosticEvent,
  DiagnosticSnapshot,
  MissingCalendarSummary,
  RuntimeUiState,
} from '../shared/ipc.js';
import { DiagnosticsStore } from './diagnostics.js';
import { qrStringToDataUrl } from './qr.js';
import { authorizeGoogleCalendarWithLoopback } from '../../connectors/google-calendar/oauth-loopback.js';
import {
  createGoogleCalendarOAuthClient,
  deleteGoogleCalendarTokens,
  isInvalidGrantError,
  loadGoogleCalendarTokens,
  resolveGoogleCalendarAuthPaths,
} from '../../connectors/google-calendar/google-calendar-auth.js';
import { createDesktopGoogleCalendarTokenStore } from './google-token-store.js';
import { GoogleCalendarConnector } from '../../connectors/google-calendar/google-calendar-connector.js';

type Listener = (status: DesktopStatusSnapshot) => void;
type RuntimeLike = { start(): Promise<void>; stop(reason?: string): Promise<void> };

export interface DesktopRuntimeServiceOptions {
  openExternal?: (url: string) => Promise<void> | void;
  getPaths?: () => Partial<AppPaths>;
  /** Destino de logs técnicos sanitizados (normalmente archivo rotativo en userData/logs). */
  log?: (level: 'info' | 'warning' | 'error', message: string) => void;
}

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
  private connectingGoogle = false;
  private readonly listeners = new Set<Listener>();
  private readonly diagnostics: DiagnosticsStore;
  private readonly options: DesktopRuntimeServiceOptions;
  private status: DesktopStatusSnapshot = {
    state: 'stopped',
    detail: 'Listo para iniciar.',
    components: stoppedComponents(),
  };

  constructor(options: DesktopRuntimeServiceOptions = {}) {
    this.options = options;
    this.diagnostics = new DiagnosticsStore(options.log);
  }

  private getPaths() {
    return resolveAppPaths(this.options.getPaths?.());
  }

  private getGoogleAuth() {
    const paths = this.getPaths();
    const authPaths = resolveGoogleCalendarAuthPaths(paths.googleAuthDir);
    const tokenStore = createDesktopGoogleCalendarTokenStore(authPaths);
    return { paths, authPaths, tokenStore };
  }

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
      missingCalendars: undefined,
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
        missingCalendars: undefined,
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
    if (!this.options.openExternal) {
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
              'Autoriza Google Calendar y vuelve a iniciar. En desarrollo: ejecuta "npm run calendar:auth".',
            action: 'retry',
            actionLabel: 'Ya autoricé, reintentar',
          },
          inbox: { state: 'idle', label: 'En espera', detail: 'Se activará al iniciar correctamente.' },
        },
      });
      return;
    }

    await this.connectGoogleCalendar();
  }

  async connectGoogleCalendar(): Promise<void> {
    if (this.connectingGoogle) return;
    if (!this.options.openExternal) {
      throw new Error('La conexión de Google no está disponible en este entorno.');
    }
    this.connectingGoogle = true;
    this.update({
      state: 'stopped',
      detail: 'Conecta tu cuenta de Google Calendar en el navegador...',
      whatsappQrDataUrl: undefined,
      components: {
        ...this.status.components,
        whatsapp: { state: 'idle', label: 'Detenido', detail: 'El servicio se iniciará después de autorizar Calendar.' },
        calendar: {
          state: 'starting',
          label: 'Esperando autorización',
          detail: 'Se abrió el navegador para autorizar Google Calendar. Completa el proceso y vuelve a Seresta.',
        },
        inbox: { state: 'idle', label: 'En espera', detail: 'Se activará al iniciar correctamente.' },
      },
    });
    this.diagnostics.add('info', 'Iniciando autorización OAuth de Google Calendar.');

    try {
      const { authPaths, tokenStore } = this.getGoogleAuth();
      const auth = await createGoogleCalendarOAuthClient({ paths: authPaths, tokenStore });
      await authorizeGoogleCalendarWithLoopback({
        auth,
        paths: authPaths,
        tokenStore,
        openUrl: (url) => this.options.openExternal!(url),
      });
      this.diagnostics.add('info', 'Google Calendar autorizado correctamente.');
      this.update({
        state: 'stopped',
        detail: 'Google Calendar conectado. Ya puedes iniciar Seresta.',
        whatsappQrDataUrl: undefined,
        components: {
          ...this.status.components,
          whatsapp: { state: 'idle', label: 'Detenido', detail: 'Listo para iniciar cuando quieras.' },
          calendar: {
            state: 'ok',
            label: 'Autorizado',
            detail: 'La cuenta de Google Calendar quedó conectada. Inicia el servicio para verificar acceso.',
            action: 'retry',
            actionLabel: 'Iniciar servicio',
          },
          inbox: { state: 'idle', label: 'En espera', detail: 'Se activará al iniciar correctamente.' },
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.diagnostics.add('error', `No se pudo autorizar Google Calendar: ${message}`);
      this.update({
        state: 'error',
        detail: 'No se pudo conectar Google Calendar.',
        whatsappQrDataUrl: undefined,
        components: {
          ...this.status.components,
          whatsapp: { state: 'idle', label: 'Detenido', detail: 'Se detuvo durante la autorización de Calendar.' },
          calendar: {
            state: 'action-required',
            label: 'Requiere autorización',
            detail: `No se pudo completar la autorización. ${message}`,
            action: 'reauthorize-calendar',
            actionLabel: 'Reintentar autorización',
          },
          inbox: { state: 'idle', label: 'En espera', detail: 'Se activará al iniciar correctamente.' },
        },
      });
      throw error instanceof Error ? error : new Error(message);
    } finally {
      this.connectingGoogle = false;
    }
  }

  async disconnectGoogleCalendar(): Promise<void> {
    await this.stop('disconnect-calendar');
    const { authPaths, tokenStore } = this.getGoogleAuth();
    try {
      const tokens = await tokenStore.load();
      if (tokens?.access_token || tokens?.refresh_token) {
        const auth = await createGoogleCalendarOAuthClient({ paths: authPaths, tokenStore });
        auth.setCredentials(tokens);
        try {
          const tokenToRevoke = tokens.refresh_token ?? tokens.access_token;
          if (tokenToRevoke) await auth.revokeToken(tokenToRevoke);
        } catch (error) {
          // Si falla la revocación remota, igual limpiamos localmente.
          const detail = error instanceof Error ? error.message : String(error);
          this.diagnostics.add('warning', `No se pudo revocar el token en Google (se limpiará localmente): ${detail}`);
        }
      }
    } catch (error) {
      // Si no hay credenciales/tokens legibles, seguimos con limpieza local.
      const detail = error instanceof Error ? error.message : String(error);
      this.diagnostics.add('warning', `No se pudo leer la sesión de Google para revocarla: ${detail}`);
    }

    await tokenStore.delete();
    this.diagnostics.add('info', 'Google Calendar desconectado localmente.');
    this.update({
      state: 'stopped',
      detail: 'Google Calendar desconectado. Conéctalo de nuevo cuando quieras.',
      whatsappQrDataUrl: undefined,
      components: {
        ...stoppedComponents(),
        calendar: {
          state: 'action-required',
          label: 'Desconectado',
          detail: 'La cuenta de Google fue desconectada en este equipo. Conecta una cuenta para continuar.',
          action: 'reauthorize-calendar',
          actionLabel: 'Conectar Google Calendar',
        },
      },
    });
  }

  async getCalendarAuthStatus(): Promise<{ connected: boolean; tokenPath: string; hasRefreshToken: boolean }>{
    const { authPaths, tokenStore } = this.getGoogleAuth();
    const tokens = await tokenStore.load();
    return {
      connected: !!tokens && (!!tokens.access_token || !!tokens.refresh_token),
      tokenPath: authPaths.tokenPath,
      hasRefreshToken: !!tokens?.refresh_token,
    };
  }

  private async startReal(): Promise<void> {
    const paths = this.getPaths();
    const realRuntime = createLocalRuntime({
      paths,
      deps: {
        createCalendar: async (p) => {
          const authPaths = resolveGoogleCalendarAuthPaths(p.googleAuthDir);
          const tokenStore = createDesktopGoogleCalendarTokenStore(authPaths);
          return GoogleCalendarConnector.create({ paths: authPaths, tokenStore });
        },
      },
      onEvent: (event) => {
        void this.handleRuntimeEvent(event);
      },
    });
    this.runtime = realRuntime;
    await realRuntime.start();
  }

  private async startSimulated(): Promise<void> {
    const paths = this.getPaths();
    if (existsSync(paths.businessConfigPath)) {
      const business = loadBusinessConfig(paths.businessConfigPath);
      await this.handleRuntimeEvent({
        type: 'config-ok',
        configPath: paths.businessConfigPath,
        businessName: business.name,
      });
      const barbers = business.barbers ?? [];
      const activeBarbers = barbers.filter((b) => b.active);
      if (barbers.length > 0 && activeBarbers.length === 0) {
        throw new Error(
          'No se puede iniciar: todos los barberos registrados están inactivos. Activa al menos uno en «Barberos» antes de iniciar.',
        );
      }
      let unlinkedCount = 0;
      for (const barber of activeBarbers) {
        const calId = barber.googleCalendarId?.trim();
        if (!calId || calId === 'pending-calendar') {
          unlinkedCount += 1;
          await this.handleRuntimeEvent({
            type: 'calendar-missing',
            barberId: barber.id,
            barberName: barber.name,
            reason: 'Este barbero activo no tiene un calendario vinculado.',
          });
        }
      }
      if (unlinkedCount > 0) {
        throw new Error(
          'No se puede iniciar: hay barberos activos sin calendario vinculado.',
        );
      }
    }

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
          missingCalendars: undefined,
          components: {
            ...this.status.components,
            calendar: { state: 'ok', label: 'Conectado', detail: 'Acceso al calendario verificado.' },
          },
        });
        break;
      case 'calendar-missing':
        this.recordMissingCalendar(event);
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
      const invalidGrant = /invalid_grant/i.test(message);
      if (invalidGrant) void this.cleanupInvalidGrantTokens();
      this.update({
        state: fatal ? 'error' : this.status.state,
        detail: invalidGrant
          ? 'La conexión con Google Calendar venció o fue revocada. Reconecta tu cuenta.'
          : 'Hay un problema con la autorización de Google Calendar.',
        components: {
          ...this.status.components,
          calendar: {
            state: 'action-required',
            label: invalidGrant ? 'Reconexión requerida' : 'Requiere autorización',
            detail: invalidGrant
              ? 'La autorización de Google ya no es válida (invalid_grant). Se limpiaron los tokens locales. Vuelve a conectar Google Calendar.'
              : 'La autorización de Google Calendar falta, expiró o no es válida. Reautoriza y vuelve a iniciar.',
            action: 'reauthorize-calendar',
            actionLabel: invalidGrant ? 'Reconectar Google' : 'Reautorizar',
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

  private recordMissingCalendar(event: {
    calendarId?: string;
    barberId?: string;
    barberName?: string;
    status?: number;
    reason?: string;
  }): void {
    const key = (item: { barberId?: string; calendarId?: string }): string =>
      `${item.barberId ?? ''}|${item.calendarId ?? ''}`;
    const current = this.status.missingCalendars ?? [];
    const next: MissingCalendarSummary[] = current.filter((item) => key(item) !== key(event));
    next.push({
      ...(event.calendarId ? { calendarId: event.calendarId } : {}),
      ...(event.barberId ? { barberId: event.barberId } : {}),
      ...(event.barberName ? { barberName: event.barberName } : {}),
      ...(event.status !== undefined ? { status: event.status } : {}),
      ...(event.reason ? { reason: event.reason } : {}),
    });
    this.diagnostics.add(
      'warning',
      `Calendario no disponible: ${event.barberName ?? event.calendarId ?? 'sin identificar'}.`,
    );
    this.update({
      ...this.status,
      missingCalendars: next,
      components: {
        ...this.status.components,
        calendar: {
          state: 'action-required',
          label: event.calendarId
            ? event.status === 403
              ? 'Calendario sin acceso'
              : 'Calendario no encontrado'
            : 'Calendario pendiente',
          detail: this.describeMissingCalendars(next),
          action: 'open-barbers',
          actionLabel: 'Revisar calendarios',
        },
      },
    });
  }

  private describeMissingCalendars(missing: MissingCalendarSummary[]): string {
    const nameOf = (item: MissingCalendarSummary): string =>
      item.barberName ? `«${item.barberName}»` : 'el negocio';
    const unlinked = missing.filter((item) => !item.calendarId).map(nameOf);
    const broken = missing.filter((item) => item.calendarId).map(nameOf);
    const parts: string[] = [];
    if (unlinked.length > 0) parts.push(`${unlinked.join(', ')} sin calendario vinculado`);
    if (broken.length > 0) parts.push(`${broken.join(', ')} con calendario eliminado o sin acceso`);
    return `Revisa ${parts.join('; ')}. Crea un calendario nuevo o vincula uno existente desde «Barberos».`;
  }

  private handleStartError(message: string): void {
    this.runtime = null;
    this.diagnostics.add('error', `No se pudo iniciar: ${message}`);
    const missing = this.status.missingCalendars ?? [];
    if (missing.length > 0) {
      this.update({
        state: 'error',
        detail: 'No se pudo iniciar: revisa los calendarios de tus barberos.',
        whatsappQrDataUrl: undefined,
        missingCalendars: missing,
        components: {
          whatsapp: {
            state: 'idle',
            label: 'Sin iniciar',
            detail: 'Se iniciará cuando los calendarios estén listos.',
            action: 'retry',
            actionLabel: 'Reintentar',
          },
          calendar: {
            state: 'action-required',
            label: missing.some((item) => item.calendarId)
              ? 'Calendario no encontrado'
              : 'Calendario pendiente',
            detail: this.describeMissingCalendars(missing),
            action: 'open-barbers',
            actionLabel: 'Revisar calendarios',
          },
          inbox: { state: 'idle', label: 'En espera', detail: 'Se activará cuando el inicio sea exitoso.' },
        },
      });
      return;
    }
    const calendarProblem = isCalendarAuthProblem(message);
    const invalidGrant = /invalid_grant/i.test(message);
    if (invalidGrant) void this.cleanupInvalidGrantTokens();
    const calendarAlreadyOk = this.status.components.calendar.state === 'ok' && !calendarProblem;
    this.update({
      state: 'error',
      detail: calendarProblem
        ? 'No se pudo iniciar Seresta Local: falta conectar o reautorizar Google Calendar.'
        : (message || 'No se pudo iniciar Seresta Local. Revisa los detalles y vuelve a intentar.'),
      whatsappQrDataUrl: undefined,
      components: {
        whatsapp: calendarAlreadyOk
          ? {
              state: 'error',
              label: 'Error al conectar',
              detail: message || 'Falló la inicialización de WhatsApp Web. Cierra ventanas previas y reintenta.',
              action: 'retry',
              actionLabel: 'Reintentar',
            }
          : {
              state: 'idle',
              label: 'Sin iniciar',
              detail: calendarProblem
                ? 'No se inició porque faltó validar Calendar.'
                : 'No se pudo completar el inicio.',
              action: 'retry',
              actionLabel: 'Reintentar',
            },
        calendar: calendarAlreadyOk
          ? this.status.components.calendar
          : calendarProblem
            ? {
                state: 'action-required',
                label: invalidGrant ? 'Reconexión requerida' : 'Requiere autorización',
                detail: invalidGrant
                  ? 'La autorización de Google ya no es válida (invalid_grant). Se limpiaron los tokens locales. Vuelve a conectar Google Calendar.'
                  : 'Falta autorizar Google Calendar o la autorización no es válida. Puedes conectar desde la app.',
                action: 'reauthorize-calendar',
                actionLabel: invalidGrant ? 'Reconectar Google' : 'Conectar Google Calendar',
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

  private async cleanupInvalidGrantTokens(): Promise<void> {
    try {
      const { tokenStore } = this.getGoogleAuth();
      await tokenStore.delete();
      this.diagnostics.add('warning', 'Tokens de Google Calendar inválidos eliminados localmente (invalid_grant).');
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      this.diagnostics.add('warning', `No se pudieron eliminar tokens inválidos: ${detail}`);
    }
  }

  private update(next: DesktopStatusSnapshot): void {
    this.status = next;
    for (const listener of this.listeners) {
      listener(this.status);
    }
  }
}
