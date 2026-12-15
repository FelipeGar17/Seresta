import {
  IconAlertTriangle,
  IconCalendar,
  IconCalendarPlus,
  IconCheck,
  IconChevronRight,
  IconPlus,
  IconRefresh,
  IconTrash,
  IconUserPlus,
} from '@tabler/icons-preact';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, errorMessage } from '../api.js';
import type { GoogleCalendarListItemDto } from '../api.js';
import {
  COMMON_TIMEZONES,
  createEmptyBarberDraft,
  createEmptyServiceDraft,
} from '../config-model.js';
import type {
  BarberDraft,
  BusinessFormDraft,
  JsonObject,
  ServiceDraft,
} from '../config-model.js';
import {
  FIRST_RUN_STEPS,
  createFirstRunDraft,
  firstFailingStep,
  firstRunStepChecks,
  firstRunToConfig,
  normalizeWhatsappDigits,
  summarizeWeeklyHours,
} from '../first-run.js';
import type { FirstRunStepId } from '../first-run.js';
import { notify } from '../notify.js';
import { mascotAssetPath } from '../status-copy.js';
import { HoursEditor } from './HoursEditor.js';

export interface FirstRunWizardProps {
  config: JsonObject | undefined;
  onSaveConfig(next: JsonObject): Promise<void>;
  onReloadConfig(): Promise<void>;
  onFinish(options: { startRuntime: boolean }): void;
  onDismiss(): void;
}

type WizardStage = FirstRunStepId | 'welcome';
type WizardBusy = 'save' | 'google' | 'calendars' | 'create-calendar' | null;
type GoogleConnection = 'checking' | 'connected' | 'disconnected';

export function FirstRunWizard(props: FirstRunWizardProps) {
  const [draft, setDraft] = useState<BusinessFormDraft>(() => createFirstRunDraft(props.config));
  const [stage, setStage] = useState<WizardStage>('welcome');
  const [attempted, setAttempted] = useState<ReadonlySet<FirstRunStepId>>(() => new Set());
  const [busy, setBusy] = useState<WizardBusy>(null);
  const [googleState, setGoogleState] = useState<GoogleConnection>('checking');
  const [calendarList, setCalendarList] = useState<GoogleCalendarListItemDto[] | null>(null);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [newCalendarName, setNewCalendarName] = useState('');

  const checks = firstRunStepChecks(draft);
  const stepIndex = FIRST_RUN_STEPS.findIndex((step) => step.id === stage);
  const currentStep = stepIndex >= 0 ? FIRST_RUN_STEPS[stepIndex] : undefined;

  function patchDraft(patch: Partial<BusinessFormDraft>): void {
    setDraft((prev) => ({ ...prev, ...patch }));
  }

  function markAttempted(step: FirstRunStepId): void {
    setAttempted((prev) => {
      if (prev.has(step)) return prev;
      const next = new Set(prev);
      next.add(step);
      return next;
    });
  }

  const refreshGoogleStatus = useCallback(async (): Promise<void> => {
    try {
      const status = await api.getGoogleAuthStatus();
      setGoogleState(status.connected ? 'connected' : 'disconnected');
    } catch {
      setGoogleState('disconnected');
    }
  }, []);

  useEffect(() => {
    void refreshGoogleStatus();
  }, [refreshGoogleStatus]);

  async function loadCalendars(): Promise<void> {
    setBusy('calendars');
    setCalendarError(null);
    setCalendarList(null);
    try {
      const items = await api.listGoogleCalendars();
      setCalendarList(items);
    } catch (error) {
      setCalendarError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  // Al entrar al paso de calendario con Google conectado, mostrar la lista una sola vez.
  useEffect(() => {
    if (stage !== 'calendar' || googleState !== 'connected') return;
    if (calendarList !== null || calendarError !== null || busy !== null) return;
    void loadCalendars();
  }, [stage, googleState, calendarList, calendarError, busy]);

  function goTo(next: WizardStage): void {
    if (busy !== null) return;
    setStage(next);
  }

  function goBack(): void {
    if (busy !== null) return;
    if (stage === 'welcome' || stage === 'business') {
      setStage('welcome');
      return;
    }
    const previous = FIRST_RUN_STEPS[stepIndex - 1];
    if (previous) setStage(previous.id);
  }

  function goNext(): void {
    if (busy !== null) return;
    if (stage === 'welcome') {
      setStage('business');
      return;
    }
    if (!checks[stage].ok) {
      markAttempted(stage);
      return;
    }
    const next = FIRST_RUN_STEPS[stepIndex + 1];
    if (next) setStage(next.id);
  }

  function addService(): void {
    patchDraft({ services: [...draft.services, createEmptyServiceDraft()] });
  }

  function updateService(uid: string, patch: Partial<ServiceDraft>): void {
    patchDraft({
      services: draft.services.map((service) =>
        service.uid === uid ? { ...service, ...patch } : service,
      ),
    });
  }

  function removeService(uid: string): void {
    const next = draft.services.filter((service) => service.uid !== uid);
    patchDraft({ services: next.length > 0 ? next : [createEmptyServiceDraft()] });
  }

  function addBarber(): void {
    patchDraft({ barbers: [...draft.barbers, createEmptyBarberDraft()] });
  }

  function updateBarber(uid: string, patch: Partial<BarberDraft>): void {
    patchDraft({
      barbers: draft.barbers.map((barber) =>
        barber.uid === uid ? { ...barber, ...patch } : barber,
      ),
    });
  }

  function removeBarber(uid: string): void {
    patchDraft({ barbers: draft.barbers.filter((barber) => barber.uid !== uid) });
  }

  async function handleConnectGoogle(): Promise<void> {
    if (busy !== null) return;
    setBusy('google');
    try {
      await api.connectGoogle();
      setGoogleState('connected');
      notify.success(
        'Google Calendar conectado',
        'Ya puedo ver tus calendarios para agendar las citas.',
      );
    } catch (error) {
      setGoogleState('disconnected');
      notify.error('No se pudo conectar Google Calendar', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function handleCreateCalendar(): Promise<void> {
    if (busy !== null) return;
    const summary = newCalendarName.trim() || `${draft.name.trim() || 'Mi negocio'} - Citas`;
    setBusy('create-calendar');
    try {
      const created = await api.createGoogleCalendar({
        summary,
        timeZone: draft.timeZone.trim(),
      });
      patchDraft({ calendarId: created.id });
      setNewCalendarName('');
      notify.success(
        'Calendario creado',
        `Se creó «${summary}» y quedó seleccionado para tu negocio.`,
      );
    } catch (error) {
      notify.error('No se pudo crear el calendario', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function handleFinish(startRuntime: boolean): Promise<void> {
    if (busy !== null) return;
    const failing = firstFailingStep(draft);
    if (failing) {
      markAttempted(failing);
      setStage(failing);
      notify.warning(
        'Falta completar un paso',
        'Revisa los datos marcados en rojo antes de guardar.',
      );
      return;
    }

    setBusy('save');
    try {
      const payload = firstRunToConfig(
        { ...draft, whatsappNumber: normalizeWhatsappDigits(draft.whatsappNumber) },
        props.config,
      );
      await props.onSaveConfig(payload);
    } catch (error) {
      notify.error('No se pudo guardar la configuración', errorMessage(error));
      setBusy(null);
      return;
    }

    let pending: string | undefined;
    if (draft.barbers.some((barber) => barber.name.trim())) {
      try {
        const ensured = await api.ensureBarberCalendars();
        await props.onReloadConfig();
        if (!ensured.ok) {
          pending =
            ensured.error ?? 'No se pudieron crear todos los calendarios de los barberos.';
        }
      } catch (error) {
        pending = `La configuración se guardó, pero faltan los calendarios de tus barberos: ${errorMessage(error)}`;
      }
    }

    setBusy(null);
    props.onFinish({ startRuntime });
    if (pending) {
      notify.warning('Configuración guardada con un pendiente', pending);
    }
  }

  function renderIssues() {
    if (stage === 'welcome' || !attempted.has(stage) || checks[stage].ok) return null;
    return (
      <div class="inline-callout" role="alert">
        <div class="inline-callout-head">
          <IconAlertTriangle size={18} aria-hidden="true" />
          <strong>Revisa estos datos</strong>
        </div>
        <ul class="first-run-issues">
          {checks[stage].issues.map((issue, index) => (
            <li key={`${index}-${issue.message}`}>{issue.message}</li>
          ))}
        </ul>
      </div>
    );
  }

  function renderStepBody() {
    switch (stage) {
      case 'business':
        return (
          <div class="form-grid-2">
            <label class="field">
              <span class="field-label">Nombre del negocio *</span>
              <input
                type="text"
                class="input"
                placeholder="Ej: Barbería El Corte"
                value={draft.name}
                onInput={(e) => patchDraft({ name: e.currentTarget.value })}
              />
              <span class="field-hint">Así saludará Seresta a tus clientes por WhatsApp.</span>
            </label>

            <label class="field">
              <span class="field-label">WhatsApp del negocio *</span>
              <input
                type="tel"
                class="input"
                placeholder="Ej: 573001112233"
                value={draft.whatsappNumber}
                onInput={(e) => patchDraft({ whatsappNumber: e.currentTarget.value })}
                onBlur={() =>
                  patchDraft({ whatsappNumber: normalizeWhatsappDigits(draft.whatsappNumber) })
                }
              />
              <span class="field-hint">Con código de país. Se guarda solo con dígitos.</span>
            </label>

            <label class="field field-full">
              <span class="field-label">Zona horaria *</span>
              <input
                type="text"
                class="input"
                list="first-run-timezones"
                placeholder="Ej: America/Bogota"
                value={draft.timeZone}
                onInput={(e) => patchDraft({ timeZone: e.currentTarget.value })}
              />
              <datalist id="first-run-timezones">
                {COMMON_TIMEZONES.map((timeZone) => (
                  <option key={timeZone} value={timeZone} />
                ))}
              </datalist>
              <span class="field-hint">
                Define cómo se calculan «hoy», «mañana» y el cierre de cada jornada.
              </span>
            </label>
          </div>
        );

      case 'services':
        return (
          <div class="editor-stack">
            {draft.services.map((service, index) => (
              <div class="service-editor-card" key={service.uid}>
                <div class="first-run-service-grid">
                  <label class="field">
                    <span class="field-label">Servicio {index + 1} *</span>
                    <input
                      type="text"
                      class="input"
                      placeholder="Ej: Corte clásico"
                      value={service.name}
                      onInput={(e) => updateService(service.uid, { name: e.currentTarget.value })}
                    />
                  </label>

                  <label class="field">
                    <span class="field-label">Duración (min) *</span>
                    <input
                      type="number"
                      min={5}
                      step={5}
                      class="input"
                      value={service.durationMinutes}
                      onInput={(e) =>
                        updateService(service.uid, {
                          durationMinutes: Number(e.currentTarget.value),
                        })
                      }
                    />
                  </label>

                  <label class="field">
                    <span class="field-label">Precio</span>
                    <input
                      type="number"
                      min={0}
                      step={100}
                      class="input"
                      value={service.price}
                      onInput={(e) =>
                        updateService(service.uid, { price: Number(e.currentTarget.value) })
                      }
                    />
                  </label>

                  <button
                    type="button"
                    class="btn btn-sm btn-danger-ghost btn-icon"
                    title="Quitar servicio"
                    aria-label={`Quitar servicio ${service.name || index + 1}`}
                    onClick={() => removeService(service.uid)}
                  >
                    <IconTrash size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}

            <div>
              <button type="button" class="btn btn-sm" onClick={addService}>
                <IconPlus size={15} aria-hidden="true" />
                Agregar otro servicio
              </button>
            </div>
          </div>
        );

      case 'hours':
        return (
          <div class="surface-card">
            <div class="surface-card-body">
              <HoursEditor
                value={draft.businessHours}
                onChange={(businessHours) => patchDraft({ businessHours })}
              />
            </div>
          </div>
        );

      case 'team':
        return (
          <div class="editor-stack">
            <div class="inline-callout">
              <div class="inline-callout-head">
                <IconUserPlus size={18} aria-hidden="true" />
                <strong>¿Trabajas solo?</strong>
              </div>
              <p class="field-hint">
                Puedes dejar esta lista vacía y usar el calendario del negocio. Si agregas
                barberos, Seresta creará un calendario para cada uno al guardar.
              </p>
            </div>

            {draft.barbers.map((barber, index) => (
              <div class="service-editor-card" key={barber.uid}>
                <div class="first-run-team-grid">
                  <label class="field">
                    <span class="field-label">Nombre del barbero {index + 1} *</span>
                    <input
                      type="text"
                      class="input"
                      placeholder="Ej: Carlos"
                      value={barber.name}
                      onInput={(e) => updateBarber(barber.uid, { name: e.currentTarget.value })}
                    />
                  </label>

                  <label class="field">
                    <span class="field-label">Correo de Google (opcional)</span>
                    <input
                      type="email"
                      class="input"
                      placeholder="Ej: carlos@gmail.com"
                      value={barber.email}
                      onInput={(e) => updateBarber(barber.uid, { email: e.currentTarget.value })}
                    />
                  </label>

                  <button
                    type="button"
                    class="btn btn-sm btn-danger-ghost btn-icon"
                    title="Quitar barbero"
                    aria-label={`Quitar barbero ${barber.name || index + 1}`}
                    onClick={() => removeBarber(barber.uid)}
                  >
                    <IconTrash size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}

            <div>
              <button type="button" class="btn btn-sm" onClick={addBarber}>
                <IconUserPlus size={15} aria-hidden="true" />
                Agregar barbero
              </button>
            </div>
          </div>
        );

      case 'calendar':
        return (
          <div class="editor-stack">
            <div class="first-run-google-state">
              <span class={`status-pill ${googleState === 'connected' ? 'tone-success' : 'tone-warning'}`}>
                {googleState === 'checking'
                  ? 'Comprobando Google…'
                  : googleState === 'connected'
                    ? 'Google Calendar conectado'
                    : 'Google Calendar sin conectar'}
              </span>
              {googleState !== 'connected' && (
                <button
                  type="button"
                  class="btn btn-primary"
                  disabled={busy !== null}
                  onClick={() => void handleConnectGoogle()}
                >
                  {busy === 'google' ? 'Esperando autorización…' : 'Conectar mi cuenta de Google'}
                </button>
              )}
              {googleState === 'connected' && (
                <button
                  type="button"
                  class="btn btn-sm btn-ghost"
                  disabled={busy !== null}
                  onClick={() => void refreshGoogleStatus()}
                >
                  <IconRefresh size={15} aria-hidden="true" />
                  Actualizar estado
                </button>
              )}
            </div>

            {googleState === 'connected' && (
              <div class="surface-card">
                <div class="surface-card-header">
                  <div>
                    <h3 class="surface-card-title">Elegir un calendario de mi cuenta</h3>
                    <p class="surface-card-meta">
                      Se usará para las citas del negocio. Puedes cambiarlo después.
                    </p>
                  </div>
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost"
                    disabled={busy !== null}
                    onClick={() => void loadCalendars()}
                  >
                    <IconRefresh size={15} aria-hidden="true" />
                    Recargar
                  </button>
                </div>
                <div class="surface-card-body">
                  {busy === 'calendars' && <p class="field-hint">Cargando calendarios…</p>}
                  {calendarError && (
                    <div class="inline-callout" role="alert">
                      <div class="inline-callout-head">
                        <IconAlertTriangle size={18} aria-hidden="true" />
                        <strong>No se pudieron cargar los calendarios</strong>
                      </div>
                      <p class="field-hint">{calendarError}</p>
                    </div>
                  )}
                  {calendarList && calendarList.length === 0 && (
                    <p class="field-hint">
                      La cuenta no tiene calendarios editables. Crea uno nuevo abajo.
                    </p>
                  )}
                  {calendarList && calendarList.length > 0 && (
                    <div class="editor-stack">
                      {calendarList.map((calendar) => (
                        <label
                          key={calendar.id}
                          class={`first-run-option ${draft.calendarId === calendar.id ? 'is-selected' : ''}`}
                        >
                          <input
                            type="radio"
                            name="first-run-calendar"
                            checked={draft.calendarId === calendar.id}
                            onChange={() => patchDraft({ calendarId: calendar.id })}
                          />
                          <span>
                            <strong>{calendar.summary}</strong>
                            {calendar.primary ? ' (principal)' : ''}
                            <span class="field-hint"> — {calendar.id}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div class="surface-card">
              <div class="surface-card-header">
                <div>
                  <h3 class="surface-card-title">O crear un calendario nuevo</h3>
                  <p class="surface-card-meta">
                    Un calendario dedicado solo para las citas de Seresta.
                  </p>
                </div>
              </div>
              <div class="surface-card-body">
                <div class="form-grid-2">
                  <label class="field">
                    <span class="field-label">Nombre del calendario</span>
                    <input
                      type="text"
                      class="input"
                      placeholder={`${draft.name.trim() || 'Mi negocio'} - Citas`}
                      value={newCalendarName}
                      onInput={(e) => setNewCalendarName(e.currentTarget.value)}
                    />
                  </label>
                  <div class="field">
                    <span class="field-label">&nbsp;</span>
                    <button
                      type="button"
                      class="btn"
                      disabled={busy !== null || googleState !== 'connected'}
                      onClick={() => void handleCreateCalendar()}
                    >
                      <IconCalendarPlus size={16} aria-hidden="true" />
                      {busy === 'create-calendar' ? 'Creando…' : 'Crear calendario'}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {draft.calendarId.trim() && (
              <div class="first-run-selected">
                <IconCalendar size={16} aria-hidden="true" />
                <span>
                  Calendario seleccionado: <strong>{draft.calendarId.trim()}</strong>
                </span>
              </div>
            )}

            <details class="advanced-details">
              <summary>Opción avanzada: escribir el ID del calendario</summary>
              <div class="advanced-details-body">
                <label class="field">
                  <span class="field-label">ID de Google Calendar</span>
                  <input
                    type="text"
                    class="input"
                    placeholder="Ej: abc123@group.calendar.google.com"
                    value={draft.calendarId}
                    onInput={(e) => patchDraft({ calendarId: e.currentTarget.value })}
                  />
                  <span class="field-hint">
                    Úsalo solo si ya conoces el identificador exacto del calendario.
                  </span>
                </label>
              </div>
            </details>
          </div>
        );

      case 'review':
        return (
          <div class="editor-stack">
            <div class="surface-card">
              <div class="surface-card-body first-run-summary">
                {renderSummaryRow(
                  'Negocio',
                  draft.name.trim() || 'Sin nombre',
                  `${normalizeWhatsappDigits(draft.whatsappNumber)} · ${draft.timeZone.trim()}`,
                  'business',
                )}
                {renderSummaryRow(
                  'Servicios',
                  draft.services
                    .filter((service) => service.name.trim())
                    .map((service) => `${service.name.trim()} (${service.durationMinutes} min)`)
                    .join(' · ') || 'Sin servicios',
                  '',
                  'services',
                )}
                {renderSummaryRow('Horarios', summarizeWeeklyHours(draft), '', 'hours')}
                {renderSummaryRow(
                  'Equipo',
                  draft.barbers.length === 0
                    ? 'Solo yo (calendario del negocio)'
                    : draft.barbers.map((barber) => barber.name.trim()).filter(Boolean).join(' · '),
                  '',
                  'team',
                )}
                {renderSummaryRow('Calendario', draft.calendarId.trim() || 'Sin calendario', '', 'calendar')}
              </div>
            </div>

            <p class="field-hint">
              Al guardar, Seresta queda configurada. Para recibir mensajes deberás iniciarla y
              escanear el código QR de WhatsApp desde Inicio.
            </p>
          </div>
        );

      default:
        return <div />;
    }
  }

  function renderSummaryRow(
    label: string,
    value: string,
    detail: string,
    target: FirstRunStepId,
  ) {
    return (
      <div class="first-run-summary-row" key={label}>
        <div>
          <span class="field-label">{label}</span>
          <p class="first-run-summary-value">{value}</p>
          {detail && <p class="field-hint">{detail}</p>}
        </div>
        <button type="button" class="btn btn-sm btn-ghost" onClick={() => goTo(target)}>
          Editar
        </button>
      </div>
    );
  }

  return (
    <div
      class="first-run-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Configuración inicial"
    >
      <div class="first-run-card first-run-wizard">
        {stage === 'welcome' ? (
          <>
            <div class="first-run-card-head">
              <img
                class="first-run-mascot"
                src={mascotAssetPath('saludo')}
                alt=""
                aria-hidden="true"
              />
              <div>
                <p class="eyebrow">Bienvenido a Seresta</p>
                <h1 class="first-run-title">Vamos a preparar tu negocio</h1>
                <p class="view-subtitle">
                  Te acompaño paso a paso. Toma unos minutos y puedes salir cuando quieras;
                  retomaremos desde aquí la próxima vez.
                </p>
              </div>
            </div>

            <ol class="first-run-steps">
              <li>
                <strong>Tu negocio:</strong> nombre, WhatsApp y zona horaria.
              </li>
              <li>
                <strong>Servicios y horarios:</strong> qué ofreces y cuándo atiendes.
              </li>
              <li>
                <strong>Equipo:</strong> quién atiende (opcional).
              </li>
              <li>
                <strong>Google Calendar:</strong> dónde se agendan las citas.
              </li>
            </ol>

            <div class="btn-row first-run-actions">
              <button
                type="button"
                class="btn btn-primary btn-lg"
                onClick={() => setStage('business')}
              >
                Empezar
              </button>
              <button type="button" class="btn" onClick={props.onDismiss}>
                Más tarde
              </button>
            </div>
          </>
        ) : (
          <>
            <div class="first-run-wizard-head">
              <div>
                <p class="eyebrow">Configuración inicial</p>
                <h1 class="first-run-title first-run-step-title">{currentStep?.title}</h1>
                <p class="view-subtitle">{currentStep?.description}</p>
              </div>
              <button type="button" class="btn btn-sm btn-ghost" onClick={props.onDismiss}>
                Salir
              </button>
            </div>

            <ol class="first-run-stepper" aria-label="Pasos de la configuración">
              {FIRST_RUN_STEPS.map((step, index) => {
                const done = step.id !== 'review' && checks[step.id].ok;
                const active = stage === step.id;
                return (
                  <li key={step.id}>
                    <button
                      type="button"
                      class={`first-run-step ${active ? 'is-active' : ''} ${done ? 'is-done' : ''}`}
                      aria-current={active ? 'step' : undefined}
                      disabled={busy !== null}
                      onClick={() => goTo(step.id)}
                    >
                      <span class="first-run-step-dot">
                        {done ? <IconCheck size={13} aria-hidden="true" /> : index + 1}
                      </span>
                      <span class="first-run-step-label">{step.label}</span>
                    </button>
                  </li>
                );
              })}
            </ol>

            <div class="first-run-body">
              {renderStepBody()}
              {renderIssues()}
            </div>

            <div class="first-run-footer">
              <span class="field-hint">
                Paso {stepIndex + 1} de {FIRST_RUN_STEPS.length}
              </span>
              <div class="btn-row">
                <button
                  type="button"
                  class="btn btn-ghost"
                  disabled={busy !== null}
                  onClick={goBack}
                >
                  Atrás
                </button>

                {stage === 'review' ? (
                  <>
                    <button
                      type="button"
                      class="btn"
                      disabled={busy !== null}
                      onClick={() => void handleFinish(false)}
                    >
                      Guardar sin iniciar
                    </button>
                    <button
                      type="button"
                      class="btn btn-primary"
                      disabled={busy !== null}
                      onClick={() => void handleFinish(true)}
                    >
                      {busy === 'save' ? 'Guardando…' : 'Guardar y empezar'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    class="btn btn-primary"
                    disabled={busy !== null}
                    onClick={goNext}
                  >
                    Continuar
                    <IconChevronRight size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
