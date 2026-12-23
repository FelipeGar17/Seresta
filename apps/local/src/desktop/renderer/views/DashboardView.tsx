import {
  IconAlertCircle,
  IconAlertTriangle,
  IconBrandWhatsapp,
  IconCalendar,
  IconCalendarCheck,
  IconCalendarOff,
  IconCircleCheck,
  IconClock,
  IconCut,
  IconLoader2,
  IconPlayerPause,
  IconPlayerPlay,
  IconRefresh,
  IconTerminal2,
  IconUserOff,
  IconUserPlus,
} from '@tabler/icons-preact';
import { useState } from 'preact/hooks';
import { api, errorMessage } from '../api.js';
import type { ComponentStatus, ConfigStatus, DesktopStatusSnapshot, DiagnosticEvent } from '../api.js';
import { QrBanner } from '../components/QrBanner.js';
import type { NavSection } from '../components/Sidebar.js';
import {
  calendarLink,
  formatCalendarDate,
  isBusinessClosedOn,
  readBarbers,
  readBusinessName,
  readBusinessType,
  readCustomStaffLabel,
  readTimeZone,
  todayInTimeZone,
  withBarberActive,
  withBarberClosure,
  withBusinessClosure,
} from '../config-model.js';
import type { BarberSummary, JsonObject } from '../config-model.js';
import { staffPluralLabel, staffSingularLabel } from '../business-profile-ui.js';
import { confirmAction, notify, openExternalCalendar } from '../notify.js';
import {
  bannerFor,
  hasCalendarProblem,
  mascotAssetPath,
  needsCalendarReauth,
  toneForComponent,
} from '../status-copy.js';
import type { Tone } from '../status-copy.js';

export type QuickNavigateTarget =
  | { section: NavSection }
  | { section: 'barbers'; intent: 'add-barber' }
  | { section: 'config'; tab: 'general' | 'services' | 'hours'; intent?: 'add-service' };

export interface DashboardViewProps {
  status: DesktopStatusSnapshot;
  config: JsonObject | undefined;
  configStatus: ConfigStatus | undefined;
  events: DiagnosticEvent[];
  onSaveConfig(next: JsonObject): Promise<void>;
  onNavigate(target: QuickNavigateTarget): void;
  onOpenFirstRunWizard?(): void;
}

function ToneIcon({ tone, size = 28 }: { tone: Tone; size?: number }) {
  switch (tone) {
    case 'success':
      return <IconCircleCheck size={size} aria-hidden="true" />;
    case 'warning':
      return <IconAlertTriangle size={size} aria-hidden="true" />;
    case 'danger':
      return <IconAlertCircle size={size} aria-hidden="true" />;
    case 'info':
      return <IconLoader2 size={size} aria-hidden="true" />;
    case 'neutral':
    default:
      return <IconPlayerPlay size={size} aria-hidden="true" />;
  }
}

export function DashboardView(props: DashboardViewProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const businessName =
    readBusinessName(props.config) ??
    props.status.businessName ??
    props.configStatus?.businessName ??
    'Tu negocio';
  const timeZone = readTimeZone(props.config);
  const todayIso = todayInTimeZone(timeZone);
  const todayFormatted = formatCalendarDate(todayIso);
  const closedToday = isBusinessClosedOn(props.config, todayIso);
  const allBarbers = readBarbers(props.config, todayIso);
  const activeBarbers = allBarbers.filter((b) => b.active);
  const workingTodayCount = closedToday
    ? 0
    : activeBarbers.filter((b) => !b.closedToday).length;
  const staffPlural = staffPluralLabel({
    businessType: readBusinessType(props.config),
    ...readCustomStaffLabel(props.config),
  });
  const staffSingular = staffSingularLabel({
    businessType: readBusinessType(props.config),
    ...readCustomStaffLabel(props.config),
  });
  const staffPluralLower = staffPlural.toLocaleLowerCase('es-CO');
  const staffSingularLower = staffSingular.toLocaleLowerCase('es-CO');

  const banner = bannerFor(props.status);
  const configMissingOrInvalid = Boolean(props.configStatus && (!props.configStatus.exists || !props.configStatus.valid));

  async function runBusy(key: string, task: () => Promise<void>): Promise<void> {
    if (busyAction) return;
    setBusyAction(key);
    try {
      await task();
    } finally {
      setBusyAction(null);
    }
  }

  async function handleStart(): Promise<void> {
    if (configMissingOrInvalid) {
      notify.warning(
        'Primero completa la configuración',
        props.configStatus?.error ?? 'Usa el asistente paso a paso antes de iniciar Seresta.',
      );
      if (props.onOpenFirstRunWizard) {
        props.onOpenFirstRunWizard();
      } else {
        props.onNavigate({ section: 'config', tab: 'general' });
      }
      return;
    }
    await runBusy('start', async () => {
      try {
        notify.info('Encendiendo Seresta…', 'Conectando WhatsApp y verificando Google Calendar.');
        await api.startRuntime();
      } catch (error) {
        notify.error('No se pudo iniciar Seresta', errorMessage(error));
      }
    });
  }

  async function handleStop(): Promise<void> {
    const confirmed = await confirmAction({
      title: '¿Detener a Seresta ahora?',
      text: 'Mientras esté detenida, tus clientes NO recibirán respuestas automáticas ni podrán agendar por WhatsApp.',
      confirmText: 'Sí, detener Seresta',
      cancelText: 'Seguir atendiendo',
      tone: 'danger',
    });
    if (!confirmed) return;

    await runBusy('stop', async () => {
      try {
        await api.stopRuntime();
      } catch (error) {
        notify.error('No se pudo detener Seresta', errorMessage(error));
      }
    });
  }

  async function handleRetry(): Promise<void> {
    await runBusy('retry', async () => {
      try {
        notify.info('Reintentando conexión…', 'Reiniciando los servicios de Seresta.');
        await api.retryRuntime();
      } catch (error) {
        notify.error('El reintento falló', errorMessage(error));
      }
    });
  }

  async function handleCalendarReauth(): Promise<void> {
    await runBusy('reauth', async () => {
      try {
        notify.info(
          'Abriendo autorización de Google.',
          'Completa el permiso en tu navegador y vuelve a Seresta.',
        );
        await api.requestCalendarReauth();
        notify.success(
          'Google Calendar conectado',
          'La autorización se completó. Puedes iniciar Seresta o verificar calendarios.',
        );
      } catch (error) {
        notify.error('No se pudo conectar Google Calendar', errorMessage(error));
      }
    });
  }

  async function handleToggleBusinessToday(): Promise<void> {
    if (!props.config) {
      notify.warning('Aún no hay configuración', 'Guarda los datos del negocio primero.');
      props.onNavigate({ section: 'config', tab: 'general' });
      return;
    }
    const nextClosed = !closedToday;
    if (nextClosed) {
      const confirmed = await confirmAction({
        title: '¿Cerrar la agenda de hoy para todo el negocio?',
        text: `Hoy (${todayFormatted}) nadie podrá agendar nuevas citas con ningún ${staffSingularLower}. Puedes reabrir el día con un clic cuando quieras.`,
        confirmText: 'Sí, cerrar hoy',
        cancelText: 'No, mantener abierto',
        tone: 'warning',
      });
      if (!confirmed) return;
    }
    const currentConfig = props.config;
    await runBusy('toggle-today', async () => {
      try {
        await props.onSaveConfig(withBusinessClosure(currentConfig, todayIso, nextClosed));
        if (nextClosed) {
          notify.warning(
            'Agenda de hoy cerrada',
            `Confirmado: hoy (${todayFormatted}) NO se recibirán citas para hoy.`,
          );
        } else {
          notify.success(
            'Agenda de hoy reabierta',
            `Confirmado: hoy (${todayFormatted}) el negocio vuelve a estar disponible según su horario.`,
          );
        }
      } catch (error) {
        notify.error('No se pudo cambiar el estado de hoy', errorMessage(error));
      }
    });
  }

  async function handleToggleBarberToday(barber: BarberSummary): Promise<void> {
    if (!props.config) return;
    const nextClosed = !barber.closedToday;
    const currentConfig = props.config;
    await runBusy(`barber-today-${barber.id}`, async () => {
      try {
        await props.onSaveConfig(withBarberClosure(currentConfig, barber.id, todayIso, nextClosed));
        if (nextClosed) {
          notify.warning(
            `Guardado: ${barber.name} NO trabaja hoy`,
            'No se ofrecerán citas con él para el día de hoy.',
          );
        } else {
          notify.success(
            `Guardado: ${barber.name} SÍ trabaja hoy`,
            'Vuelve a estar disponible para citas hoy.',
          );
        }
      } catch (error) {
        notify.error(`No se pudo actualizar a ${barber.name}`, errorMessage(error));
      }
    });
  }

  async function handleDeactivateBarber(barber: BarberSummary): Promise<void> {
    if (!props.config) return;
    const confirmed = await confirmAction({
      title: `¿Desactivar a ${barber.name}?`,
      text: `${barber.name} dejará de ofrecerse para nuevas citas por WhatsApp. Es una baja segura: su historial y su calendario de Google NO se borran.`,
      confirmText: `Sí, desactivar a ${barber.name}`,
      cancelText: 'Cancelar',
      tone: 'danger',
    });
    if (!confirmed) return;

    const currentConfig = props.config;
    await runBusy(`barber-off-${barber.id}`, async () => {
      try {
        await props.onSaveConfig(withBarberActive(currentConfig, barber.id, false));
        notify.info(
          `${barber.name} quedó sin recibir citas`,
          `Ya no recibe nuevas citas. Puedes reactivarlo en la sección «${staffPlural}».`,
        );
      } catch (error) {
        notify.error(`No se pudo desactivar a ${barber.name}`, errorMessage(error));
      }
    });
  }

  function renderComponentAction(component: ComponentStatus) {
    if (component.action === 'open-barbers') {
      return (
        <button
          type="button"
          class="btn btn-sm btn-warning-solid"
          onClick={() => props.onNavigate({ section: 'barbers' })}
        >
          {component.actionLabel ?? 'Revisar calendarios'}
        </button>
      );
    }
    if (component.action === 'reauthorize-calendar') {
      return (
        <button
          type="button"
          class="btn btn-sm btn-dark"
          disabled={busyAction !== null}
          onClick={() => void handleCalendarReauth()}
        >
          {component.actionLabel ?? 'Reconectar Google'}
        </button>
      );
    }
    if (component.action === 'retry') {
      return (
        <button
          type="button"
          class="btn btn-sm btn-warning-solid"
          disabled={busyAction !== null}
          onClick={() => void handleRetry()}
        >
          {component.actionLabel ?? 'Reintentar ahora'}
        </button>
      );
    }
    return (
      <button
        type="button"
        class="btn btn-sm"
        onClick={() => props.onNavigate({ section: 'connections' })}
      >
        Ver detalle
      </button>
    );
  }

  const waTone = toneForComponent(props.status.components.whatsapp.state);
  const calTone = toneForComponent(props.status.components.calendar.state);
  const inboxTone = toneForComponent(props.status.components.inbox.state);
  const recentEvents = props.events.slice(0, 6);

  return (
    <div class="view-container">
      {/* Encabezado: nombre del negocio + control principal */}
      <header class="view-header">
        <div>
          <h1 class="view-title">{businessName}</h1>
          <p class="view-subtitle">
            Hoy es {todayFormatted}
            {closedToday ? ' · Agenda de hoy cerrada' : ''}
          </p>
        </div>

        <div class="btn-row" data-tour="runtime-controls">
          {props.status.state === 'stopped' && (
            <button
              type="button"
              class="btn btn-lg btn-start-solid"
              disabled={busyAction !== null}
              onClick={() => void handleStart()}
            >
              <IconPlayerPlay size={18} aria-hidden="true" />
              {busyAction === 'start' ? 'Encendiendo…' : 'Iniciar Seresta'}
            </button>
          )}

          {(props.status.state === 'disconnected' || props.status.state === 'error') && (
            <button
              type="button"
              class="btn btn-lg btn-warning-solid"
              disabled={busyAction !== null}
              onClick={() => void handleRetry()}
            >
              <IconRefresh size={18} aria-hidden="true" />
              {busyAction === 'retry' ? 'Reintentando…' : 'Reintentar'}
            </button>
          )}

          {props.status.state !== 'stopped' && (
            <button
              type="button"
              class="btn btn-lg btn-dark"
              disabled={busyAction !== null}
              onClick={() => void handleStop()}
            >
              <IconPlayerPause size={18} aria-hidden="true" />
              {busyAction === 'stop' ? 'Deteniendo…' : 'Detener'}
            </button>
          )}
        </div>
      </header>

      {/* Banner principal de estado + Mascota Seresta */}
      <section class={`hero-banner tone-${banner.tone}`} data-tour="hero-banner" aria-live="polite">
        <div class="hero-banner-left">
          <div class="hero-banner-icon">
            <ToneIcon tone={banner.tone} size={32} />
          </div>
          <div class="hero-banner-copy">
            <h2 class="hero-banner-title">{banner.title}</h2>
            <p class="hero-banner-sub">{banner.subtitle}</p>
            {(configMissingOrInvalid || hasCalendarProblem(props.status) || needsCalendarReauth(props.status)) && (
              <div class="hero-banner-actions">
                {configMissingOrInvalid && (
                  <button
                    type="button"
                    class="btn btn-sm btn-dark"
                    onClick={() =>
                      props.onOpenFirstRunWizard
                        ? props.onOpenFirstRunWizard()
                        : props.onNavigate({ section: 'config', tab: 'general' })
                    }
                  >
                    Abrir asistente inicial
                  </button>
                )}
                {hasCalendarProblem(props.status) && (
                  <button
                    type="button"
                    class="btn btn-sm btn-dark"
                    onClick={() => props.onNavigate({ section: 'barbers' })}
                  >
                    Revisar calendarios
                  </button>
                )}
                {needsCalendarReauth(props.status) && (
                  <button
                    type="button"
                    class="btn btn-sm btn-dark"
                    disabled={busyAction !== null}
                    onClick={() => void handleCalendarReauth()}
                  >
                    Reconectar Google Calendar
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        <div class="hero-mascot-wrap">
          <img
            key={banner.mascot}
            class="hero-mascot seresta-float seresta-pop"
            src={mascotAssetPath(banner.mascot)}
            alt=""
            aria-hidden="true"
          />
        </div>
      </section>

      {/* QR de WhatsApp cuando hace falta vincular */}
      {props.status.whatsappQrDataUrl && <QrBanner qrDataUrl={props.status.whatsappQrDataUrl} />}

      {/* 3 tarjetas por componente */}
      <section class="component-cards-grid" data-tour="component-cards" aria-label="Estado de servicios">
        <article class="component-card">
          <div class="component-card-head">
            <IconBrandWhatsapp size={22} aria-hidden="true" />
            <span>WhatsApp</span>
          </div>
          <div class={`component-card-status tone-${waTone}`}>
            <ToneIcon tone={waTone} size={17} />
            <span>{props.status.components.whatsapp.label}</span>
          </div>
          <p class="component-card-detail">{props.status.components.whatsapp.detail}</p>
          {renderComponentAction(props.status.components.whatsapp)}
        </article>

        <article class="component-card">
          <div class="component-card-head">
            <IconCalendar size={22} aria-hidden="true" />
            <span>Google Calendar</span>
          </div>
          <div class={`component-card-status tone-${calTone}`}>
            <ToneIcon tone={calTone} size={17} />
            <span>{props.status.components.calendar.label}</span>
          </div>
          <p class="component-card-detail">{props.status.components.calendar.detail}</p>
          {renderComponentAction(props.status.components.calendar)}
        </article>

        <article class="component-card">
          <div class="component-card-head">
            <img
              class="component-card-isotipo"
              src="./assets/seresta-isotipo.svg"
              alt=""
              aria-hidden="true"
            />
            <span>Seresta (Bandeja)</span>
          </div>
          <div class={`component-card-status tone-${inboxTone}`}>
            <ToneIcon tone={inboxTone} size={17} />
            <span>{props.status.components.inbox.label}</span>
          </div>
          <p class="component-card-detail">{props.status.components.inbox.detail}</p>
          {renderComponentAction(props.status.components.inbox)}
        </article>
      </section>

      {/* 4 accesos rápidos del día a día */}
      <section class="quick-tiles-grid" data-tour="quick-tiles" aria-label="Accesos rápidos">
        <button
          type="button"
          class={`quick-tile ${closedToday ? 'is-closed-today' : ''}`}
          disabled={busyAction !== null}
          onClick={() => void handleToggleBusinessToday()}
        >
          {closedToday ? (
            <IconCalendarCheck size={22} aria-hidden="true" />
          ) : (
            <IconCalendarOff size={22} aria-hidden="true" />
          )}
          <span>{closedToday ? 'Reabrir hoy' : 'Cerrar hoy'}</span>
        </button>

        <button
          type="button"
          class="quick-tile"
          onClick={() => props.onNavigate({ section: 'barbers', intent: 'add-barber' })}
        >
          <IconUserPlus size={22} aria-hidden="true" />
          <span>Agregar {staffSingularLower}</span>
        </button>

        <button
          type="button"
          class="quick-tile"
          onClick={() => props.onNavigate({ section: 'config', tab: 'services', intent: 'add-service' })}
        >
          <IconCut size={22} aria-hidden="true" />
          <span>Agregar servicio</span>
        </button>

        <button
          type="button"
          class="quick-tile"
          onClick={() => props.onNavigate({ section: 'config', tab: 'hours' })}
        >
          <IconClock size={22} aria-hidden="true" />
          <span>Cambiar horarios</span>
        </button>
      </section>

      {/* Equipo de hoy */}
      <section class="surface-card" data-tour="today-barbers" aria-labelledby="today-barbers-heading">
        <div class="surface-card-header">
          <h2 id="today-barbers-heading" class="surface-card-title">
            {staffPlural} de hoy
          </h2>
          <span class="surface-card-meta">
            {closedToday
              ? 'Negocio cerrado hoy'
              : activeBarbers.length > 0
                ? `${workingTodayCount} de ${activeBarbers.length} atienden hoy`
                : `Sin ${staffPluralLower} activos`}
          </span>
        </div>

        {activeBarbers.length === 0 ? (
          <div class="empty-state">
            <p>
              {allBarbers.length === 0
                ? `Aún no has registrado ${staffPluralLower} en tu equipo.`
                : `Todos los ${staffPluralLower} registrados están inactivos.`}
            </p>
            <button
              type="button"
              class="btn btn-sm btn-primary"
              onClick={() => props.onNavigate({ section: 'barbers' })}
            >
              Ir a {staffPlural}
            </button>
          </div>
        ) : (
          <div class="today-barber-list">
            {activeBarbers.map((barber) => {
              const link = calendarLink(barber);
              const worksToday = !closedToday && !barber.closedToday;
              return (
                <div key={barber.id} class="today-barber-row">
                  <div class="today-barber-info">
                    <div class="today-barber-name">{barber.name}</div>
                    <div class="today-barber-sub">
                      {closedToday ? (
                        <span class="text-warn">Negocio cerrado hoy</span>
                      ) : worksToday ? (
                        <span class="text-ok">Sí trabaja hoy</span>
                      ) : (
                        <span class="text-muted">No trabaja hoy</span>
                      )}
                      {!barber.calendarId && (
                        <span class="text-warn">· Falta crear su calendario</span>
                      )}
                    </div>
                  </div>

                  <div class="btn-row">
                    <button
                      type="button"
                      class="btn btn-sm"
                      onClick={() => openExternalCalendar(link, barber.name)}
                    >
                      <IconCalendar size={16} aria-hidden="true" />
                      Calendario
                    </button>

                    <button
                      type="button"
                      class="btn btn-sm"
                      disabled={busyAction !== null || closedToday}
                      onClick={() => void handleToggleBarberToday(barber)}
                    >
                      {barber.closedToday ? 'Sí trabaja hoy' : 'Hoy no trabaja'}
                    </button>

                    <button
                      type="button"
                      class="btn btn-sm btn-danger-ghost btn-icon"
                      title={`Desactivar a ${barber.name} (conserva historial)`}
                      aria-label={`Desactivar a ${barber.name}`}
                      disabled={busyAction !== null}
                      onClick={() => void handleDeactivateBarber(barber)}
                    >
                      <IconUserOff size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Consola desplegable discreta */}
      <details class="console-details">
        <summary class="console-summary">
          <span class="console-summary-left">
            <IconTerminal2 size={18} aria-hidden="true" />
            <span>Consola: lo último que pasó ({props.events.length})</span>
          </span>
          <span class="field-hint">Clic para abrir o cerrar</span>
        </summary>
        <div class="console-log-list">
          {recentEvents.length === 0 ? (
            <div class="text-muted">Aún no hay eventos registrados en esta sesión.</div>
          ) : (
            recentEvents.map((ev, idx) => {
              const formattedTime = new Date(ev.time).toLocaleTimeString('es-CO', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              });
              return (
                <div key={`${ev.time}-${idx}`} class={`console-log-item level-${ev.level}`}>
                  {formattedTime} · {ev.message}
                </div>
              );
            })
          )}
          <div>
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              onClick={() => props.onNavigate({ section: 'help' })}
            >
              Ver historial completo y exportar en Ayuda
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}
