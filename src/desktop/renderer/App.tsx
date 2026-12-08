import { useEffect, useRef, useState } from 'preact/hooks';
import type { DesktopStatusSnapshot, RuntimeUiState } from './api.js';
import { Sidebar } from './components/Sidebar.js';
import type { NavSection } from './components/Sidebar.js';
import { readBusinessName } from './config-model.js';
import { useBusinessConfig, useDiagnosticEvents, useRuntimeStatus } from './hooks.js';
import { confirmAction, notify } from './notify.js';
import { transitionToast } from './status-copy.js';
import { BarbersView } from './views/BarbersView.js';
import { ConfigView } from './views/ConfigView.js';
import type { ConfigTab } from './views/ConfigView.js';
import { ConnectionsView } from './views/ConnectionsView.js';
import { DashboardView } from './views/DashboardView.js';
import type { QuickNavigateTarget } from './views/DashboardView.js';
import { HelpView } from './views/HelpView.js';

const INITIAL_STATUS: DesktopStatusSnapshot = {
  state: 'stopped',
  detail: 'Cargando estado…',
  components: {
    whatsapp: { state: 'idle', label: 'En espera', detail: 'Comprobando estado…' },
    calendar: { state: 'idle', label: 'En espera', detail: 'Comprobando estado…' },
    inbox: { state: 'idle', label: 'En espera', detail: 'Comprobando estado…' },
  },
};

function computeConnectionsAttention(status: DesktopStatusSnapshot): 'warning' | 'danger' | null {
  const states = [
    status.components.whatsapp.state,
    status.components.calendar.state,
    status.components.inbox.state,
  ];
  if (status.state === 'error' || states.includes('error')) return 'danger';
  if (
    status.state === 'awaiting-whatsapp-link' ||
    status.state === 'disconnected' ||
    states.includes('action-required') ||
    states.includes('warning')
  ) {
    return 'warning';
  }
  return null;
}

export function App() {
  const liveStatus = useRuntimeStatus();
  const status = liveStatus ?? INITIAL_STATUS;
  const businessConfig = useBusinessConfig();
  const diagnostics = useDiagnosticEvents(liveStatus);

  const [section, setSection] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [configTab, setConfigTab] = useState<ConfigTab>('general');
  const [autoAddBarber, setAutoAddBarber] = useState(false);
  const [autoAddService, setAutoAddService] = useState(false);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);

  const prevRuntimeState = useRef<RuntimeUiState | null>(null);

  useEffect(() => {
    if (!liveStatus) return;
    if (prevRuntimeState.current !== null) {
      const toast = transitionToast(prevRuntimeState.current, liveStatus);
      if (toast) {
        notify[toast.type](toast.title, toast.detail);
      }
    }
    prevRuntimeState.current = liveStatus.state;
  }, [liveStatus]);

  async function requestSectionChange(nextSection: NavSection): Promise<boolean> {
    if (nextSection === section) return true;
    if (hasUnsavedEdits) {
      const leave = await confirmAction({
        title: 'Tienes cambios sin guardar',
        text: 'Si cambias de sección ahora, los cambios que no hayas guardado se descartarán.',
        confirmText: 'Salir sin guardar',
        cancelText: 'Quedarme aquí',
        tone: 'warning',
      });
      if (!leave) return false;
      setHasUnsavedEdits(false);
    }
    setSection(nextSection);
    return true;
  }

  async function handleQuickNavigate(target: QuickNavigateTarget): Promise<void> {
    const moved = await requestSectionChange(target.section);
    if (!moved) return;
    if ('tab' in target) {
      setConfigTab(target.tab);
      if (target.intent === 'add-service') {
        setAutoAddService(true);
      }
    } else if ('intent' in target && target.intent === 'add-barber') {
      setAutoAddBarber(true);
    }
  }

  const businessName =
    readBusinessName(businessConfig.config) ??
    status.businessName ??
    businessConfig.status?.businessName ??
    'Sin configurar';

  const configAttention = Boolean(
    businessConfig.status && (!businessConfig.status.exists || !businessConfig.status.valid),
  );

  return (
    <div class={`app-shell ${sidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}>
      <Sidebar
        active={section}
        collapsed={sidebarCollapsed}
        businessName={businessName}
        runtimeState={status.state}
        connectionsAttention={computeConnectionsAttention(status)}
        configAttention={configAttention}
        onSelect={(next) => void requestSectionChange(next)}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
      />

      <main class="main-area">
        {section === 'dashboard' && (
          <DashboardView
            status={status}
            config={businessConfig.config}
            configStatus={businessConfig.status}
            events={diagnostics.events}
            onSaveConfig={businessConfig.save}
            onNavigate={(target) => void handleQuickNavigate(target)}
          />
        )}

        {section === 'barbers' && (
          <BarbersView
            config={businessConfig.config}
            runtimeState={status.state}
            autoAddBarber={autoAddBarber}
            onConsumeAutoAdd={() => setAutoAddBarber(false)}
            onDirtyChange={setHasUnsavedEdits}
            onSaveConfig={businessConfig.save}
            onReloadConfig={businessConfig.reload}
          />
        )}

        {section === 'connections' && (
          <ConnectionsView
            status={status}
            config={businessConfig.config}
            onReloadConfig={businessConfig.reload}
          />
        )}

        {section === 'config' && (
          <ConfigView
            config={businessConfig.config}
            runtimeState={status.state}
            activeTab={configTab}
            autoAddService={autoAddService}
            onTabChange={setConfigTab}
            onConsumeAutoAddService={() => setAutoAddService(false)}
            onDirtyChange={setHasUnsavedEdits}
            onSaveConfig={businessConfig.save}
          />
        )}

        {section === 'help' && (
          <HelpView events={diagnostics.events} onRefresh={diagnostics.refresh} />
        )}
      </main>
    </div>
  );
}
