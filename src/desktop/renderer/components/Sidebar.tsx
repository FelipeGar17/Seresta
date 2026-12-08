import {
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
  IconRobot,
  IconScissors,
  IconSettings,
} from '@tabler/icons-preact';
import type { ComponentChildren } from 'preact';
import type { RuntimeUiState } from '../api.js';
import { RUNTIME_LABEL, toneForRuntime } from '../status-copy.js';
import type { Tone } from '../status-copy.js';

export type NavSection = 'dashboard' | 'barbers' | 'connections' | 'config' | 'help';

export interface SidebarProps {
  active: NavSection;
  collapsed: boolean;
  businessName: string;
  runtimeState: RuntimeUiState;
  connectionsAttention: 'warning' | 'danger' | null;
  configAttention: boolean;
  onSelect(section: NavSection): void;
  onToggleCollapse(): void;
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

  const items: NavItemDef[] = [
    {
      id: 'dashboard',
      label: 'Inicio',
      hint: 'Estado general, accesos rápidos y barberos de hoy',
      icon: <IconHome size={20} aria-hidden="true" />,
      dot: null,
    },
    {
      id: 'barbers',
      label: 'Barberos',
      hint: 'Equipo, calendarios individuales y horario propio',
      icon: <IconScissors size={20} aria-hidden="true" />,
      dot: null,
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
          <div class="sidebar-logo" aria-hidden="true">
            <IconRobot size={22} />
          </div>
          <div class="sidebar-brand-text">
            <div class="sidebar-brand-title">Seresta</div>
            <div class="sidebar-brand-sub">Asistente local</div>
          </div>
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

      <nav class="sidebar-nav">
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
