import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { api, errorMessage } from './api.js';
import type { DesktopStatusSnapshot, MigrationOffer, RuntimeUiState } from './api.js';
import { CelebrationOverlay } from './components/CelebrationOverlay.js';
import type { CelebrationState } from './components/CelebrationOverlay.js';
import { FirstRunWizard } from './components/FirstRunWizard.js';
import { MigrationModal } from './components/MigrationModal.js';
import { Sidebar } from './components/Sidebar.js';
import type { NavSection } from './components/Sidebar.js';
import { readBarbers, readBusinessName, readBusinessType, readCustomStaffLabel, todayInTimeZone, readTimeZone } from './config-model.js';
import { staffPluralLabel } from './business-profile-ui.js';
import { summarizeMigrationItems } from './data-copy.js';
import { useBusinessConfig, useDiagnosticEvents, useRuntimeStatus } from './hooks.js';
import { confirmAction, notify } from './notify.js';
import { hasCalendarProblem, transitionToast } from './status-copy.js';
import { hasSeenWelcomeTour, startSerestaTour } from './tour.js';
import { BackupsView } from './views/BackupsView.js';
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
  const [celebration, setCelebration] = useState<CelebrationState | null>(null);
  const [firstRunDismissed, setFirstRunDismissed] = useState(false);
  const [forceFirstRunOpen, setForceFirstRunOpen] = useState(false);
  const [pendingDashboardTour, setPendingDashboardTour] = useState(false);
  const [migrationOffer, setMigrationOffer] = useState<MigrationOffer | null>(null);
  const [migrationBusy, setMigrationBusy] = useState<'apply' | 'dismiss' | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);

  const prevRuntimeState = useRef<RuntimeUiState | null>(null);
  const celebrationSeq = useRef(0);

  const migrationPending =
    migrationOffer?.status === 'pending' && migrationOffer.items.length > 0;

  const isFirstRun = Boolean(
    businessConfig.status && (!businessConfig.status.exists || !businessConfig.status.valid),
  );
  const showFirstRun =
    !migrationPending && (forceFirstRunOpen || (isFirstRun && !firstRunDismissed));

  const triggerCelebration = useCallback((title: string, subtitle: string) => {
    celebrationSeq.current += 1;
    setCelebration({ id: celebrationSeq.current, title, subtitle });
  }, []);

  const dismissCelebration = useCallback(() => {
    setCelebration(null);
  }, []);

  // Detectar instalación anterior al abrir la ventana. La copia solo se hace
  // cuando el usuario pulsa «Copiar datos» (decisión explícita).
  useEffect(() => {
    let active = true;
    if (typeof api.getMigrationOffer !== 'function') return;
    void api
      .getMigrationOffer()
      .then((offer) => {
        if (active && offer.status === 'pending' && offer.items.length > 0) {
          setMigrationOffer(offer);
        }
      })
      .catch((error: unknown) => {
        console.warn('No se pudo comprobar la migración de datos:', errorMessage(error));
      });
    return () => {
      active = false;
    };
  }, []);

  async function startRuntimeIfConfigReady(): Promise<void> {
    try {
      const configStatus = await api.getConfigStatus();
      if (configStatus.exists && configStatus.valid) {
        await api.startRuntime();
      }
    } catch (error) {
      notify.error('No se pudo iniciar Seresta', errorMessage(error));
    }
  }

  async function handleMigrationApply(): Promise<void> {
    if (migrationBusy) return;
    setMigrationBusy('apply');
    setMigrationError(null);
    try {
      const result = await api.applyMigration();
      if (!result.ok) {
        setMigrationError(result.error ?? 'No se pudieron copiar todos los datos.');
        return;
      }
      setMigrationOffer(null);
      await businessConfig.reload();
      await startRuntimeIfConfigReady();
      notify.success('Datos copiados a Seresta', summarizeMigrationItems(result.items));
    } catch (error) {
      setMigrationError(errorMessage(error));
    } finally {
      setMigrationBusy(null);
    }
  }

  async function handleMigrationDismiss(): Promise<void> {
    if (migrationBusy) return;
    setMigrationBusy('dismiss');
    setMigrationError(null);
    try {
      const offer = await api.dismissMigration();
      setMigrationOffer(offer);
      await businessConfig.reload();
      await startRuntimeIfConfigReady();
      notify.info(
        'Empezamos de cero',
        'No se copiaron los datos de la instalación anterior; siguen intactos donde estaban.',
      );
    } catch (error) {
      setMigrationError(errorMessage(error));
    } finally {
      setMigrationBusy(null);
    }
  }

  const handleLaunchTour = useCallback(
    (targetSection: NavSection) => {
      startSerestaTour(targetSection, () => {
        triggerCelebration(
          '¡Recorrido completado!',
          'Cuando necesites otra pista, pulsa «Guía interactiva» en el menú.',
        );
      });
    },
    [triggerCelebration],
  );

  // En la primera apertura con configuración ya lista (o apenas se cierra el asistente inicial),
  // lanzar el recorrido interactivo sobre la vista principal una vez que el asistente ya no está encima.
  useEffect(() => {
    if (businessConfig.loading || showFirstRun) return;
    if (!pendingDashboardTour && hasSeenWelcomeTour()) return;

    const timer = window.setTimeout(() => {
      setPendingDashboardTour(false);
      handleLaunchTour('dashboard');
    }, 340);
    return () => window.clearTimeout(timer);
  }, [businessConfig.loading, showFirstRun, pendingDashboardTour, handleLaunchTour]);

  useEffect(() => {
    if (!liveStatus) return;
    if (prevRuntimeState.current !== null && prevRuntimeState.current !== liveStatus.state) {
      const toast = transitionToast(prevRuntimeState.current, liveStatus);
      if (toast) {
        notify[toast.type](toast.title, toast.detail);
      }
      if (liveStatus.state === 'ready') {
        triggerCelebration(
          '¡Seresta está en marcha!',
          'Ya estoy recibiendo mensajes de WhatsApp y agendando citas.',
        );
      }
    }
    prevRuntimeState.current = liveStatus.state;
  }, [liveStatus, triggerCelebration]);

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

  const handleFirstRunDismiss = useCallback(() => {
    setForceFirstRunOpen(false);
    setFirstRunDismissed(true);
    setSection('dashboard');
    setPendingDashboardTour(true);
  }, []);

  const handleFirstRunFinish = useCallback(
    async (options: { startRuntime: boolean; businessName: string }) => {
      setForceFirstRunOpen(false);
      setFirstRunDismissed(true);
      setSection('dashboard');
      setPendingDashboardTour(true);
      triggerCelebration(
        '¡Tu negocio quedó configurado!',
        `Guardé los datos de ${options.businessName}. Ahora te muestro el panel principal.`,
      );
      if (!options.startRuntime) return;
      try {
        await api.startRuntime();
      } catch (error) {
        notify.error('No se pudo iniciar Seresta', errorMessage(error));
      }
    },
    [triggerCelebration],
  );

  const businessName =
    readBusinessName(businessConfig.config) ??
    status.businessName ??
    businessConfig.status?.businessName ??
    'Sin configurar';

  const staffLabel = staffPluralLabel({
    businessType: readBusinessType(businessConfig.config),
    ...readCustomStaffLabel(businessConfig.config),
  });

  const configAttention = Boolean(
    businessConfig.status && (!businessConfig.status.exists || !businessConfig.status.valid),
  );

  const todayIso = todayInTimeZone(readTimeZone(businessConfig.config));
  const hasUnlinkedActiveBarber = readBarbers(businessConfig.config, todayIso).some(
    (b) => b.active && (!b.calendarId || b.calendarId === 'pending-calendar'),
  );
  const barbersAttention: 'warning' | 'danger' | null = hasCalendarProblem(status)
    ? 'danger'
    : hasUnlinkedActiveBarber
      ? 'warning'
      : null;

  return (
    <div class={`app-shell ${sidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}>
      <Sidebar
        active={section}
        collapsed={sidebarCollapsed}
        businessName={businessName}
        staffLabel={staffLabel}
        runtimeState={status.state}
        barbersAttention={barbersAttention}
        connectionsAttention={computeConnectionsAttention(status)}
        configAttention={configAttention}
        onSelect={(next) => void requestSectionChange(next)}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onStartTour={() => handleLaunchTour(section)}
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
            onOpenFirstRunWizard={() => setForceFirstRunOpen(true)}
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
            onStartTour={() => handleLaunchTour('barbers')}
            onCelebrate={triggerCelebration}
          />
        )}

        {section === 'connections' && (
          <ConnectionsView
            status={status}
            config={businessConfig.config}
            onReloadConfig={businessConfig.reload}
            onStartTour={() => handleLaunchTour('connections')}
            onCelebrate={triggerCelebration}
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
            onStartTour={() => handleLaunchTour('config')}
            onCelebrate={triggerCelebration}
          />
        )}

        {section === 'backups' && (
          <BackupsView
            runtimeState={status.state}
            hasValidConfig={Boolean(
              businessConfig.status?.exists && businessConfig.status.valid,
            )}
            onReloadConfig={businessConfig.reload}
            onStartTour={() => handleLaunchTour('backups')}
            onCelebrate={triggerCelebration}
          />
        )}

        {section === 'help' && (
          <HelpView
            events={diagnostics.events}
            onRefresh={diagnostics.refresh}
            onStartTour={() => handleLaunchTour('help')}
          />
        )}
      </main>

      {showFirstRun && (
        <FirstRunWizard
          config={businessConfig.config}
          onSaveConfig={businessConfig.save}
          onReloadConfig={businessConfig.reload}
          onFinish={(options) => void handleFirstRunFinish(options)}
          onDismiss={handleFirstRunDismiss}
        />
      )}

      {migrationPending && migrationOffer && (
        <MigrationModal
          offer={migrationOffer}
          busy={migrationBusy}
          error={migrationError}
          onApply={() => void handleMigrationApply()}
          onDismiss={() => void handleMigrationDismiss()}
        />
      )}

      <CelebrationOverlay celebration={celebration} onDismiss={dismissCelebration} />
    </div>
  );
}
