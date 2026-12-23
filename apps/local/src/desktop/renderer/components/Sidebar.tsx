import {
  IconArchive,
  IconAlertCircle,
  IconAlertTriangle,
  IconCircleCheck,
  IconHelpCircle,
  IconHome,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconLoader2,
  IconPlayerStop,
  IconPlugConnected,
  IconScissors,
  IconSettings,
  IconSparkles,
} from '@tabler/icons-preact';
import type { ComponentChildren } from 'preact';
import type { RuntimeUiState } from '../api.js';
import { RUNTIME_LABEL, toneForRuntime } from '../status-copy.js';
import type { Tone } from '../status-copy.js';

export type NavSection = 'dashboard' | 'barbers' | 'connections' | 'config' | 'backups' | 'help';

export interface SidebarProps {
  active: NavSection;
  collapsed: boolean;
  businessName: string;
  staffLabel: string;
  runtimeState: RuntimeUiState;
  barbersAttention: 'warning' | 'danger' | null;
  connectionsAttention: 'warning' | 'danger' | null;
  configAttention: boolean;
  onSelect(section: NavSection): void;
  onToggleCollapse(): void;
  onStartTour(): void;
}

interface NavItemDef {
  id: NavSection;
  label: string;
  hint: string;
  icon: ComponentChildren;
  dot: 'warning' | 'danger' | null;
}

function RuntimeStatusIcon({ tone }: { tone: Tone }) {
  switch (tone) {
    case 'success':
      return <IconCircleCheck size={16} aria-hidden="true" />;
    case 'warning':
      return <IconAlertTriangle size={16} aria-hidden="true" />;
    case 'danger':
      return <IconAlertCircle size={16} aria-hidden="true" />;
    case 'info':
      return <IconLoader2 size={16} aria-hidden="true" />;
    case 'neutral':
    default:
      return <IconPlayerStop size={16} aria-hidden="true" />;
  }
}

export function Sidebar(props: SidebarProps) {
  const runtimeTone = toneForRuntime(props.runtimeState);
  const runtimeLabel = RUNTIME_LABEL[props.runtimeState];
  const staffLabelLower = props.staffLabel.toLocaleLowerCase('es-CO');

  const items: NavItemDef[] = [
    {
      id: 'dashboard',
      label: 'Inicio',
      hint: `Estado general, accesos rápidos y ${staffLabelLower} de hoy`,
      icon: <IconHome size={20} aria-hidden="true" />,
      dot: null,
    },
    {
      id: 'barbers',
      label: props.staffLabel,
      hint: 'Equipo, calendarios individuales y horario propio',
      icon: <IconScissors size={20} aria-hidden="true" />,
      dot: props.barbersAttention,
    },
    {
      id: 'connections',
      label: 'Conexiones',
      hint: 'WhatsApp, Google Calendar y bandeja de mensajes',
      icon: <IconPlugConnected size={20} aria-hidden="true" />,
      dot: props.connectionsAttention,
    },
    {
      id: 'config',
      label: 'Configuración',
      hint: 'Datos del negocio, servicios y horarios de atención',
      icon: <IconSettings size={20} aria-hidden="true" />,
      dot: props.configAttention ? 'warning' : null,
    },
    {
      id: 'backups',
      label: 'Copias',
      hint: 'Copias de seguridad, exportar y restaurar',
      icon: <IconArchive size={20} aria-hidden="true" />,
      dot: null,
    },
    {
      id: 'help',
      label: 'Ayuda',
      hint: 'Guía rápida y diagnóstico técnico para soporte',
      icon: <IconHelpCircle size={20} aria-hidden="true" />,
      dot: null,
    },
  ];

  return (
    <aside class="sidebar" aria-label="Menú principal">
      <div class="sidebar-brand">
        <div class="sidebar-brand-left">
          <img
            class="sidebar-logo-full"
            src="./assets/seresta-logo.svg"
            alt="Seresta"
          />
          <img
            class="sidebar-isotipo-img"
            src="./assets/seresta-isotipo.svg"
            alt="Seresta"
          />
        </div>
        <button
          type="button"
          class="sidebar-collapse-btn"
          title={props.collapsed ? 'Expandir menú lateral' : 'Reducir menú a iconos'}
          aria-label={props.collapsed ? 'Expandir menú lateral' : 'Reducir menú a iconos'}
          onClick={props.onToggleCollapse}
        >
          {props.collapsed ? (
            <IconLayoutSidebarLeftExpand size={18} aria-hidden="true" />
          ) : (
            <IconLayoutSidebarLeftCollapse size={18} aria-hidden="true" />
          )}
        </button>
      </div>

      <nav class="sidebar-nav" data-tour="sidebar-nav">
        {items.map((item) => {
          const isActive = item.id === props.active;
          return (
            <button
              key={item.id}
              type="button"
              class={`nav-item ${isActive ? 'is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              title={`${item.label}: ${item.hint}`}
              onClick={() => props.onSelect(item.id)}
            >
              {item.icon}
              <span class="nav-item-label">{item.label}</span>
              {item.dot && (
                <span
                  class={`nav-dot nav-dot-${item.dot}`}
                  title="Requiere tu atención"
                  aria-label="Requiere atención"
                />
              )}
            </button>
          );
        })}
      </nav>

      <button
        type="button"
        class="sidebar-tour-btn"
        title="Recorrido interactivo paso a paso con Seresta"
        onClick={props.onStartTour}
      >
        <IconSparkles size={17} aria-hidden="true" />
        <span class="sidebar-tour-label">Guía interactiva</span>
      </button>

      <div class="sidebar-footer">
        <div class="sidebar-business-name" title={props.businessName}>
          {props.businessName}
        </div>
        <div
          class={`sidebar-runtime-pill tone-${runtimeTone}`}
          title={`Estado de Seresta: ${runtimeLabel}`}
        >
          <RuntimeStatusIcon tone={runtimeTone} />
          <span class="sidebar-runtime-text">{runtimeLabel}</span>
        </div>
      </div>
    </aside>
  );
}
