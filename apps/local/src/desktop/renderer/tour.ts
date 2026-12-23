import { driver } from 'driver.js';
import type { DriveStep } from 'driver.js';
import type { NavSection } from './components/Sidebar.js';
import { mascotAssetPath } from './status-copy.js';
import type { Mascot } from './status-copy.js';

interface SerestaTourStep {
  element?: string;
  mascot: Mascot;
  title: string;
  description: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
}

const TOUR_SEEN_KEY = 'seresta.desktop.tour.v1.seen';

export function hasSeenWelcomeTour(): boolean {
  try {
    return window.localStorage.getItem(TOUR_SEEN_KEY) === '1';
  } catch {
    return true;
  }
}

export function markWelcomeTourSeen(): void {
  try {
    window.localStorage.setItem(TOUR_SEEN_KEY, '1');
  } catch {
    // Sin acceso a localStorage; continuar sin error.
  }
}

const SECTION_TOURS: Record<NavSection, SerestaTourStep[]> = {
  dashboard: [
    {
      mascot: 'saludo',
      title: '¡Hola! Soy Seresta, tu asistente',
      description:
        'Te enseño en 30 segundos cómo controlar las citas de tu negocio desde aquí, como en un recorrido rápido.',
    },
    {
      element: '[data-tour="hero-banner"]',
      mascot: 'explicando',
      side: 'bottom',
      title: '1. Semáforo principal',
      description:
        'Aquí siempre te diré con total claridad si SÍ estoy respondiendo WhatsApp o si falta algún paso por completar.',
    },
    {
      element: '[data-tour="runtime-controls"]',
      mascot: 'trabajando',
      side: 'bottom',
      title: '2. Encender o pausar',
      description:
        'Desde este botón me pones en marcha o me detienes cuando quieras. Antes de apagarme siempre te pediré confirmación.',
    },
    {
      element: '[data-tour="component-cards"]',
      mascot: 'pensando',
      side: 'top',
      title: '3. Tus 3 conexiones',
      description:
        'De un vistazo ves si WhatsApp, Google Calendar y la bandeja local están al día. Si algo falla, aquí mismo sale el botón para resolverlo.',
    },
    {
      element: '[data-tour="quick-tiles"]',
      mascot: 'explicando',
      side: 'top',
      title: '4. Atajos del día a día',
      description:
        '¿Cerraste hoy por festivo o llegó alguien nuevo al equipo? Usa estos 4 botones rápidos sin buscar menús complicados.',
    },
    {
      element: '[data-tour="today-barbers"]',
      mascot: 'feliz',
      side: 'top',
      title: '5. Equipo de hoy',
      description:
        'Marca con un clic si alguien «Hoy no trabaja» o abre su Google Calendar directo en tu navegador.',
    },
    {
      element: '[data-tour="sidebar-nav"]',
      mascot: 'celebracion',
      side: 'right',
      title: '¡Listo para empezar!',
      description:
        'En este menú lateral puedes entrar a tu equipo, Conexiones, Configuración, Copias o Ayuda cuando lo necesites.',
    },
  ],
  barbers: [
    {
      element: '[data-tour="barbers-actions"]',
      mascot: 'explicando',
      side: 'bottom',
      title: 'Tu equipo y sus calendarios',
      description:
        'Agrega a cada persona del equipo aquí. Cuando guardes, pulsa «Crear calendarios faltantes» y yo crearé una agenda individual en Google para cada una.',
    },
    {
      element: '[data-tour="barbers-list"]',
      mascot: 'pensando',
      side: 'top',
      title: 'Tarjetas plegables y seguras',
      description:
        'Haz clic en una tarjeta para expandir o minimizar la ficha. Si alguien deja de trabajar un tiempo, desmarca «Recibe citas»: su historial no se borra.',
    },
  ],
  connections: [
    {
      element: '[data-tour="conn-whatsapp"]',
      mascot: 'explicando',
      side: 'bottom',
      title: 'Vinculación de WhatsApp',
      description:
        'Funciona igual que WhatsApp Web: escaneas el código QR una vez con el celular del negocio y la sesión queda guardada en este equipo.',
    },
    {
      element: '[data-tour="conn-calendar"]',
      mascot: 'trabajando',
      side: 'top',
      title: 'Cuenta de Google Calendar',
      description:
        'Conecta la cuenta de Google del propietario para consultar disponibilidad real y registrar automáticamente cada cita confirmada.',
    },
  ],
  config: [
    {
      element: '[data-tour="config-tabs"]',
      mascot: 'explicando',
      side: 'bottom',
      title: 'Tres pestañas claras',
      description:
        'Separé la configuración en Datos del negocio, Servicios (con su duración) y Horarios semanales (donde puedes añadir descansos de almuerzo).',
    },
    {
      element: '[data-tour="config-savebar"]',
      mascot: 'feliz',
      side: 'top',
      title: 'Valida y guarda sin miedo',
      description:
        'Nada cambia hasta que pulses «Guardar configuración». Con «Validar» compruebo antes que todos los horarios y datos sean coherentes.',
    },
  ],
  backups: [
    {
      element: '[data-tour="backups-actions"]',
      mascot: 'explicando',
      side: 'bottom',
      title: 'Copia local o archivo exportable',
      description:
        'Crea una copia local guardada en este equipo o exporta un archivo para llevarla a otro lugar. Ambas incluyen tu configuración y tu base de datos de citas.',
    },
    {
      element: '[data-tour="backups-list"]',
      mascot: 'pensando',
      side: 'top',
      title: 'Restaurar con red de seguridad',
      description:
        'Elige cualquier copia de la lista para volver a ese punto. Antes de restaurar se detiene Seresta y se guarda automáticamente una copia de tus datos actuales.',
    },
  ],
  help: [
    {
      element: '[data-tour="help-console"]',
      mascot: 'explicando',
      side: 'top',
      title: 'Diagnóstico privado para soporte',
      description:
        'Si alguna vez necesitas ayuda técnica, exporta este archivo. Solo guarda eventos del sistema: jamás incluye chats ni teléfonos de clientes.',
    },
  ],
};

export function startSerestaTour(section: NavSection, onCompleted?: () => void): void {
  const rawSteps = SECTION_TOURS[section];
  const mascotByIndex = rawSteps.map((s) => s.mascot);

  const steps: DriveStep[] = rawSteps.map((step) => ({
    ...(step.element ? { element: step.element } : {}),
    popover: {
      title: step.title,
      description: step.description,
      ...(step.side ? { side: step.side } : {}),
    },
  }));

  const instance = driver({
    animate: true,
    smoothScroll: true,
    allowClose: true,
    skipMissingElement: true,
    stagePadding: 8,
    stageRadius: 12,
    overlayOpacity: 0.52,
    showProgress: true,
    progressText: 'Paso {{current}} de {{total}}',
    nextBtnText: 'Siguiente →',
    prevBtnText: '← Anterior',
    doneBtnText: '¡Entendido!',
    closeBtnLabel: 'Cerrar guía',
    popoverClass: 'seresta-tour-popover',
    steps,
    onPopoverRender: (popover, opts) => {
      const idx = opts.state.activeIndex ?? 0;
      const mascot = mascotByIndex[idx] ?? 'explicando';

      const existing = popover.wrapper.querySelector('.seresta-tour-header');
      if (existing) existing.remove();

      const header = document.createElement('div');
      header.className = 'seresta-tour-header';

      const img = document.createElement('img');
      img.className = 'seresta-tour-avatar';
      img.src = mascotAssetPath(mascot);
      img.alt = '';
      img.setAttribute('aria-hidden', 'true');

      const badge = document.createElement('span');
      badge.className = 'seresta-tour-badge';
      badge.textContent = 'Guía de Seresta';

      header.append(img, badge);
      popover.wrapper.insertBefore(header, popover.title);
    },
    onDestroyed: (_element, _step, opts) => {
      markWelcomeTourSeen();
      if (opts.reason === 'done' && onCompleted) {
        onCompleted();
      }
    },
  });

  instance.drive();
}
