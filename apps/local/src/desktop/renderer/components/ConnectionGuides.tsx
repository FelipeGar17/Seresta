import {
  IconBrandWhatsapp,
  IconCalendarCheck,
  IconDeviceMobile,
  IconQrcode,
  IconShieldCheck,
} from '@tabler/icons-preact';

export interface WhatsAppQrStepsGuideProps {
  /** Si es `true`, omite la introducción general (útil cuando el QR ya está en pantalla). */
  compact?: boolean;
}

/**
 * Guía visual reutilizable en lenguaje cotidiano para explicar cómo vincular WhatsApp
 * escaneando el código QR (compartida por `QrBanner`, `ConnectionsView` y `FirstRunWizard`).
 */
export function WhatsAppQrStepsGuide({ compact = false }: WhatsAppQrStepsGuideProps) {
  return (
    <div class="guide-steps-block">
      {!compact && (
        <div class="guide-intro-row">
          <IconBrandWhatsapp size={20} aria-hidden="true" />
          <p class="guide-intro-text">
            <strong>Funciona igual que WhatsApp Web:</strong> no pierdes tu número ni tus conversaciones
            personales en el celular. Seresta solo responde citas desde este computador mientras esté encendida.
          </p>
        </div>
      )}

      <ol class="guide-step-cards">
        <li class="guide-step-card">
          <span class="guide-step-num">1</span>
          <div class="guide-step-copy">
            <strong>Abre WhatsApp en el celular del negocio</strong>
            <span>Usa el teléfono donde normalmente te escriben tus clientes.</span>
          </div>
        </li>
        <li class="guide-step-card">
          <span class="guide-step-num">2</span>
          <div class="guide-step-copy">
            <strong>Entra al menú de ajustes</strong>
            <span>
              En Android toca los <strong>3 puntitos (⋮)</strong> arriba a la derecha; en iPhone toca{' '}
              <strong>Configuración (⚙️)</strong> abajo.
            </span>
          </div>
        </li>
        <li class="guide-step-card">
          <span class="guide-step-num">3</span>
          <div class="guide-step-copy">
            <strong>Toca «Dispositivos vinculados»</strong>
            <span>
              Luego pulsa el botón <strong>«Vincular un dispositivo»</strong> (te pedirá tu huella o PIN del celular).
            </span>
          </div>
        </li>
        <li class="guide-step-card">
          <span class="guide-step-num">4</span>
          <div class="guide-step-copy">
            <strong>Apunta la cámara al código QR</strong>
            <span>
              {compact
                ? 'Enfoca el cuadro QR de esta tarjeta durante un par de segundos hasta que quede conectado.'
                : 'Al encender Seresta en la pantalla Inicio aparecerá el cuadro QR: enfócalo un par de segundos y listo.'}
            </span>
          </div>
        </li>
      </ol>

      <p class="field-hint guide-security-note">
        <IconQrcode size={14} aria-hidden="true" />
        <span>
          Por tu privacidad, el código QR se crea solo en memoria y la sesión queda guardada únicamente en este computador.
        </span>
      </p>
    </div>
  );
}

export interface GoogleCalendarAuthGuideProps {
  compact?: boolean;
}

/**
 * Guía visual reutilizable en lenguaje sencillo para conectar Google Calendar por OAuth
 * sin que el propietario se asuste con la pantalla del navegador.
 */
export function GoogleCalendarAuthGuide({ compact = false }: GoogleCalendarAuthGuideProps) {
  return (
    <div class="guide-steps-block">
      {!compact && (
        <div class="guide-intro-row">
          <IconCalendarCheck size={20} aria-hidden="true" />
          <p class="guide-intro-text">
            <strong>¿Para qué sirve conectar Google Calendar?</strong> Es la agenda gratuita de tu correo{' '}
            <strong>Gmail</strong>. Cada cita confirmada aparecerá sola en tu celular (y en el de cada persona del equipo)
            para que nunca se crucen dos clientes a la misma hora.
          </p>
        </div>
      )}

      <ol class="guide-step-cards">
        <li class="guide-step-card">
          <span class="guide-step-num">1</span>
          <div class="guide-step-copy">
            <strong>Pulsa «Conectar mi cuenta de Google»</strong>
            <span>Se abrirá una pestaña en tu navegador de internet habitual (Chrome, Edge, etc.).</span>
          </div>
        </li>
        <li class="guide-step-card">
          <span class="guide-step-num">2</span>
          <div class="guide-step-copy">
            <strong>Elige el correo Gmail del negocio</strong>
            <span>Inicia sesión o selecciona la cuenta de Google donde quieras llevar las agendas.</span>
          </div>
        </li>
        <li class="guide-step-card">
          <span class="guide-step-num">3</span>
          <div class="guide-step-copy">
            <strong>Si ves «Google no ha verificado esta aplicación»</strong>
            <span>
              No te asustes: haz clic en <strong>«Configuración avanzada»</strong> (abajo a la izquierda) →{' '}
              <strong>«Ir a Seresta»</strong> → marca los permisos de calendario y pulsa <strong>«Continuar»</strong>.
            </span>
          </div>
        </li>
      </ol>

      <p class="field-hint guide-security-note">
        <IconShieldCheck size={14} aria-hidden="true" />
        <span>
          <IconDeviceMobile size={13} aria-hidden="true" /> Cuando el navegador diga «Autorización completada», regresa a
          esta ventana de Seresta.
        </span>
      </p>
    </div>
  );
}
