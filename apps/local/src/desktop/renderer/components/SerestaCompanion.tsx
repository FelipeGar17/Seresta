import {
  IconChevronRight,
  IconEyeOff,
  IconMessageChatbot,
  IconSparkles,
} from '@tabler/icons-preact';
import { useEffect, useState } from 'preact/hooks';
import type { Mascot } from '../status-copy.js';
import { SerestaDialogueCard } from './SerestaDialogueCard.js';
import type { NavSection } from './Sidebar.js';

export interface CompanionTip {
  mascot: Mascot;
  title: string;
  message: string;
}

const TIPS_BY_SECTION: Record<Exclude<NavSection, 'dashboard'>, CompanionTip[]> = {
  barbers: [
    {
      mascot: 'explicando',
      title: '¿Cómo funcionan los calendarios por persona?',
      message:
        'Cada persona activa del equipo usa su propio calendario en tu cuenta de Google. Así dos clientes pueden reservar a la misma hora con profesionales distintos.',
    },
    {
      mascot: 'pensando',
      title: 'Baja segura sin perder historial',
      message:
        'Si alguien sale de vacaciones o deja el local, solo desmarca «Recibe citas». Sus citas anteriores y su calendario en Google quedan intactos.',
    },
    {
      mascot: 'feliz',
      title: 'Creación automática en 1 clic',
      message:
        'Después de guardar el equipo, pulsa «Crear calendarios faltantes» arriba y yo me encargo de crearlos y compartirlos con su correo.',
    },
  ],
  connections: [
    {
      mascot: 'explicando',
      title: 'Todo corre en tu propio computador',
      message:
        'Tus sesiones de WhatsApp y Google Calendar se guardan localmente en este equipo. Ningún mensaje pasa por servidores intermediarios.',
    },
    {
      mascot: 'trabajando',
      title: '¿Cambiaste de celular o expiró un permiso?',
      message:
        'Si WhatsApp se desvincula aparecerá el código QR aquí mismo. Si Google pide permiso de nuevo, usa «Conectar Google Calendar» en tu navegador.',
    },
  ],
  config: [
    {
      mascot: 'explicando',
      title: 'Horarios con descanso de almuerzo',
      message:
        'En la pestaña «Horarios de atención» puedes pulsar «Agregar tramo» en cualquier día para dejar un descanso al mediodía (por ejemplo 09:00–12:30 y 14:00–19:00).',
    },
    {
      mascot: 'pensando',
      title: 'La duración del servicio manda',
      message:
        'Calculo los huecos libres sumando los minutos de cada servicio en «Servicios». Asegúrate de poner la duración real de cada atención.',
    },
    {
      mascot: 'feliz',
      title: 'Valida antes de guardar',
      message:
        'Si tienes dudas, pulsa «Validar» abajo: revisaré que no haya tramos cruzados ni campos faltantes antes de tocar tu configuración.',
    },
  ],
  backups: [
    {
      mascot: 'explicando',
      title: 'Copias locales, exportables y automáticas',
      message:
        'Desde aquí puedes crear una copia local o exportar un archivo para guardarlo fuera del equipo. Antes de actualizar o restaurar también se guarda un respaldo automático.',
    },
    {
      mascot: 'trabajando',
      title: 'Restaurar siempre con red de seguridad',
      message:
        'Al restaurar se detiene Seresta, se reemplazan la configuración y la base de datos local, y antes se conserva una copia de tus datos actuales para volver atrás.',
    },
  ],
  help: [
    {
      mascot: 'saludo',
      title: '¿Quieres que te guíe paso a paso?',
      message:
        'En cualquier pantalla puedes pulsar «Recorrido guiado» para que ilumine cada botón y te explique para qué sirve.',
    },
    {
      mascot: 'trabajando',
      title: 'Privacidad total en soporte',
      message:
        'El registro técnico de abajo nunca guarda nombres, teléfonos ni conversaciones de tus clientes: puedes exportarlo con tranquilidad.',
    },
  ],
};

const HIDDEN_STORAGE_KEY = 'seresta.companion.minimized';

export interface SerestaCompanionProps {
  section: Exclude<NavSection, 'dashboard'>;
  onStartTour(): void;
}

export function SerestaCompanion({ section, onStartTour }: SerestaCompanionProps) {
  const [tipIndex, setTipIndex] = useState(0);
  const [minimized, setMinimized] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(HIDDEN_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    setTipIndex(0);
  }, [section]);

  function toggleMinimized(next: boolean): void {
    setMinimized(next);
    try {
      window.localStorage.setItem(HIDDEN_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // Ignorar si localStorage no está disponible.
    }
  }

  const tips = TIPS_BY_SECTION[section];
  const current = tips[tipIndex % tips.length] ?? tips[0];

  if (minimized) {
    return (
      <div class="companion-minimized-bar">
        <button
          type="button"
          class="btn btn-sm btn-ghost"
          onClick={() => toggleMinimized(false)}
        >
          <IconMessageChatbot size={16} aria-hidden="true" />
          Mostrar consejos de Seresta
        </button>
        <button type="button" class="btn btn-sm btn-ghost" onClick={onStartTour}>
          <IconSparkles size={16} aria-hidden="true" />
          Recorrido guiado
        </button>
      </div>
    );
  }

  return (
    <SerestaDialogueCard
      mascot={current.mascot}
      poseKey={`${section}-${current.mascot}-${tipIndex}`}
      title={current.title}
      badge={`Consejo ${(tipIndex % tips.length) + 1} de ${tips.length}`}
      message={current.message}
      ariaLabel="Consejo de Seresta"
      actions={
        <>
          {tips.length > 1 && (
            <button
              type="button"
              class="btn btn-sm"
              onClick={() => setTipIndex((i) => (i + 1) % tips.length)}
            >
              Siguiente consejo
              <IconChevronRight size={15} aria-hidden="true" />
            </button>
          )}
          <button type="button" class="btn btn-sm btn-ghost" onClick={onStartTour}>
            <IconSparkles size={15} aria-hidden="true" />
            Guíame en pantalla
          </button>
          <button
            type="button"
            class="btn btn-sm btn-ghost"
            title="Minimizar consejos de Seresta"
            onClick={() => toggleMinimized(true)}
          >
            <IconEyeOff size={15} aria-hidden="true" />
            Minimizar
          </button>
        </>
      }
    />
  );
}
