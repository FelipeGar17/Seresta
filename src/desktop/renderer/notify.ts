import { Notyf } from 'notyf';
import Swal from 'sweetalert2';

/**
 * Mensajes emergentes y confirmaciones de Seresta.
 *
 * - Avisos (Notyf): confirman o niegan con claridad lo que acaba de ocurrir.
 * - Confirmaciones (SweetAlert2): piden confirmación explícita antes de
 *   ejecutar acciones con impacto operativo.
 */

const notyf = new Notyf({
  duration: 5000,
  dismissible: true,
  ripple: false,
  position: { x: 'right', y: 'top' },
  types: [
    { type: 'success', background: '#15803d', icon: false },
    { type: 'error', background: '#b42318', duration: 8500, icon: false },
    { type: 'warning', background: '#b45309', duration: 7000, icon: false },
    { type: 'info', background: '#4338ca', icon: false },
  ],
});

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function show(type: 'success' | 'error' | 'warning' | 'info', title: string, detail?: string): void {
  const prefix =
    type === 'success' ? '✓ ' : type === 'error' ? '✕ ' : type === 'warning' ? '⚠ ' : 'ℹ ';
  const body = detail
    ? `<div class="toast-wrap"><strong class="toast-title">${escapeHtml(prefix + title)}</strong><span class="toast-detail">${escapeHtml(detail)}</span></div>`
    : `<div class="toast-wrap"><strong class="toast-title">${escapeHtml(prefix + title)}</strong></div>`;
  notyf.open({ type, message: body });
}

export const notify = {
  success: (title: string, detail?: string) => show('success', title, detail),
  error: (title: string, detail?: string) => show('error', title, detail),
  warning: (title: string, detail?: string) => show('warning', title, detail),
  info: (title: string, detail?: string) => show('info', title, detail),
};

export interface ConfirmOptions {
  title: string;
  text: string;
  confirmText: string;
  cancelText?: string;
  tone?: 'danger' | 'warning' | 'primary';
}

export async function confirmAction(options: ConfirmOptions): Promise<boolean> {
  const tone = options.tone ?? 'primary';
  const result = await Swal.fire({
    title: options.title,
    text: options.text,
    icon: tone === 'danger' || tone === 'warning' ? 'warning' : 'question',
    showCancelButton: true,
    confirmButtonText: options.confirmText,
    cancelButtonText: options.cancelText ?? 'Cancelar',
    reverseButtons: true,
    focusCancel: tone === 'danger',
    buttonsStyling: false,
    customClass: {
      popup: 'swal-seresta',
      title: 'swal-seresta-title',
      htmlContainer: 'swal-seresta-text',
      confirmButton:
        tone === 'danger'
          ? 'btn btn-danger-solid'
          : tone === 'warning'
            ? 'btn btn-warning-solid'
            : 'btn btn-primary',
      cancelButton: 'btn btn-ghost',
      actions: 'swal-seresta-actions',
    },
  });
  return result.isConfirmed;
}

let lastExternalOpenAt = 0;

/** Abre un enlace externo en el navegador del sistema con protección contra doble clic. */
export function openExternalCalendar(url: string | undefined, ownerLabel: string): void {
  if (!url) {
    notify.warning(
      'No hay calendario vinculado',
      `Primero crea o configura el calendario de ${ownerLabel}.`,
    );
    return;
  }
  const now = Date.now();
  if (now - lastExternalOpenAt < 1200) {
    return;
  }
  lastExternalOpenAt = now;
  window.open(url, '_blank', 'noopener,noreferrer');
  notify.info(
    `Abriendo calendario de ${ownerLabel}`,
    'Se abrió en tu navegador predeterminado (si no pasa al frente, revisa la barra de tareas).',
  );
}
