import type { ComponentState, DesktopStatusSnapshot, RuntimeUiState } from '../shared/ipc.js';

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

/** Expresiones disponibles de Seresta en `./assets/seresta-<expresion>.webp`. */
export type Mascot =
  | 'saludo'
  | 'trabajando'
  | 'feliz'
  | 'pensando'
  | 'explicando'
  | 'error'
  | 'celebracion';

export function mascotAssetPath(mascot: Mascot): string {
  return `./assets/seresta-${mascot}.webp`;
}

export interface BannerCopy {
  tone: Tone;
  title: string;
  subtitle: string;
  mascot: Mascot;
}

export function needsCalendarReauth(status: DesktopStatusSnapshot): boolean {
  const calendar = status.components.calendar;
  if (calendar.action === 'reauthorize-calendar') return true;
  return calendar.state === 'action-required' && calendar.action !== 'open-barbers';
}

/** Un calendario de barbero desapareció o perdió permisos en Google. */
export function hasCalendarProblem(status: DesktopStatusSnapshot): boolean {
  return (status.missingCalendars ?? []).length > 0;
}

/** Mensaje principal: afirma o niega, sin ambigüedad, si Seresta está atendiendo. */
export function bannerFor(status: DesktopStatusSnapshot): BannerCopy {
  if (hasCalendarProblem(status)) {
    return {
      tone: 'warning',
      title: 'Falta un paso: revisa tus calendarios',
      subtitle: status.components.calendar.detail,
      mascot: 'pensando',
    };
  }
  if (status.state !== 'ready' && needsCalendarReauth(status)) {
    return {
      tone: 'warning',
      title: 'Falta un paso: reconecta Google Calendar',
      subtitle: 'Sin este permiso no puedo consultar horarios ni agendar citas.',
      mascot: 'pensando',
    };
  }
  switch (status.state) {
    case 'ready':
      return {
        tone: 'success',
        title: 'Todo listo: Seresta está atendiendo',
        subtitle: 'Estoy respondiendo WhatsApp y agendando citas en tu calendario.',
        mascot: 'feliz',
      };
    case 'starting':
      return {
        tone: 'info',
        title: 'Encendiendo Seresta…',
        subtitle: 'Estoy conectando WhatsApp, Google Calendar y la bandeja de mensajes.',
        mascot: 'trabajando',
      };
    case 'awaiting-whatsapp-link':
      return {
        tone: 'warning',
        title: 'Falta un paso: vincula WhatsApp',
        subtitle: 'Escanea el código QR con el teléfono del negocio para que pueda responder.',
        mascot: 'pensando',
      };
    case 'disconnected':
      return {
        tone: 'warning',
        title: 'WhatsApp se desconectó',
        subtitle:
          'Ahora no estoy respondiendo. Intento reconectar sola; también puedes pulsar «Reintentar».',
        mascot: 'error',
      };
    case 'error':
      return {
        tone: 'danger',
        title: 'Seresta no está atendiendo',
        subtitle: status.detail,
        mascot: 'error',
      };
    case 'stopped':
    default:
      return {
        tone: 'neutral',
        title: 'Seresta está apagada',
        subtitle: 'Los clientes no reciben respuesta. Pulsa «Iniciar Seresta» para empezar a atender.',
        mascot: 'saludo',
      };
  }
}

export function toneForComponent(state: ComponentState): Tone {
  switch (state) {
    case 'ok':
      return 'success';
    case 'starting':
      return 'info';
    case 'warning':
    case 'action-required':
      return 'warning';
    case 'error':
      return 'danger';
    case 'idle':
    default:
      return 'neutral';
  }
}

export const RUNTIME_LABEL: Record<RuntimeUiState, string> = {
  stopped: 'Apagada',
  starting: 'Encendiendo',
  'awaiting-whatsapp-link': 'Falta vincular',
  ready: 'Atendiendo',
  disconnected: 'Desconectada',
  error: 'Con problemas',
};

export function toneForRuntime(state: RuntimeUiState): Tone {
  switch (state) {
    case 'ready':
      return 'success';
    case 'starting':
      return 'info';
    case 'awaiting-whatsapp-link':
    case 'disconnected':
      return 'warning';
    case 'error':
      return 'danger';
    case 'stopped':
    default:
      return 'neutral';
  }
}

/** Aviso emergente al cambiar de estado (null = no avisar). */
export function transitionToast(
  previous: RuntimeUiState,
  status: DesktopStatusSnapshot,
): { type: 'success' | 'error' | 'warning' | 'info'; title: string; detail?: string } | null {
  if (previous === status.state) return null;
  switch (status.state) {
    case 'ready':
      return {
        type: 'success',
        title: 'Seresta está atendiendo',
        detail: 'WhatsApp y Google Calendar están conectados.',
      };
    case 'awaiting-whatsapp-link':
      return {
        type: 'warning',
        title: 'Falta vincular WhatsApp',
        detail: 'Escanea el código QR con el teléfono del negocio.',
      };
    case 'disconnected':
      return {
        type: 'warning',
        title: 'WhatsApp se desconectó',
        detail: 'No estoy respondiendo mientras reconecto.',
      };
    case 'error':
      if (hasCalendarProblem(status)) {
        return {
          type: 'warning',
          title: 'Revisa los calendarios de tus barberos',
          detail: 'Un calendario de Google ya no está disponible. Crea uno nuevo o vincula otro existente.',
        };
      }
      return needsCalendarReauth(status)
        ? {
            type: 'warning',
            title: 'Google Calendar necesita permiso',
            detail: 'Reconéctalo para seguir agendando.',
          }
        : { type: 'error', title: 'Seresta dejó de atender', detail: status.detail };
    case 'stopped':
      return previous === 'starting'
        ? null
        : {
            type: 'info',
            title: 'Seresta quedó apagada',
            detail: 'Los clientes no recibirán respuesta.',
          };
    case 'starting':
    default:
      return null;
  }
}
