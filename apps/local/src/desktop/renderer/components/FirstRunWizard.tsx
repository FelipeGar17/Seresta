import {
  IconAlertTriangle,
  IconBrandWhatsapp,
  IconCalendarCheck,
  IconCalendarPlus,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconCircleCheck,
  IconClock,
  IconCut,
  IconPlayerPlay,
  IconPlugConnected,
  IconPlus,
  IconRefresh,
  IconSparkles,
  IconTrash,
  IconUserCheck,
  IconUserPlus,
  IconUsers,
} from '@tabler/icons-preact';
import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { api, errorMessage } from '../api.js';
import type { GoogleCalendarListItemDto } from '../api.js';
import {
  COMMON_TIMEZONES,
  TIMEZONE_LABELS,
  createEmptyBarberDraft,
  createEmptyServiceDraft,
} from '../config-model.js';
import {
  UI_BUSINESS_PROFILES,
  getUiBusinessProfile,
  staffPluralLabel,
  staffSingularLabel,
} from '../business-profile-ui.js';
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
import { GoogleCalendarAuthGuide, WhatsAppQrStepsGuide } from './ConnectionGuides.js';
import { HoursEditor } from './HoursEditor.js';
import { SerestaDialogueCard } from './SerestaDialogueCard.js';

export interface FirstRunWizardProps {
  config: JsonObject | undefined;
  onSaveConfig(next: JsonObject): Promise<void>;
  onReloadConfig(): Promise<void>;
  onFinish(options: { startRuntime: boolean; businessName: string }): void;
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

  const timezoneOptions = useMemo(() => {
    const base: Array<{ value: string; label: string }> = COMMON_TIMEZONES.map((tz) => ({
      value: tz,
      label: `${TIMEZONE_LABELS[tz]} — ${tz}`,
    }));
    const currentTz = draft.timeZone.trim();
    if (currentTz && !base.some((opt) => opt.value === currentTz)) {
      base.unshift({
        value: currentTz,
        label: `Detectada en este computador (${currentTz})`,
      });
    }
    return base;
  }, [draft.timeZone]);

  const namedBarbers = useMemo(
    () => draft.barbers.map((b) => b.name.trim()).filter(Boolean),
    [draft.barbers],
  );
  const staffLabels = {
    businessType: draft.businessType,
    staffLabelSingular: draft.staffLabelSingular,
    staffLabelPlural: draft.staffLabelPlural,
  };
  const staffSingularCap = staffSingularLabel(staffLabels);
  const staffPluralCap = staffPluralLabel(staffLabels);
  const staffSingular = staffSingularCap.toLocaleLowerCase('es-CO');
  const staffPlural = staffPluralCap.toLocaleLowerCase('es-CO');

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

  const refreshGoogleStatus = useCallback(async (): Promise<boolean> => {
    try {
      const status = await api.getGoogleAuthStatus();
      setGoogleState(status.connected ? 'connected' : 'disconnected');
      return status.connected;
    } catch {
      setGoogleState('disconnected');
      return false;
    }
  }, []);

  useEffect(() => {
    void refreshGoogleStatus();
  }, [refreshGoogleStatus]);

  const loadCalendars = useCallback(async (): Promise<void> => {
    setBusy('calendars');
    setCalendarError(null);
    try {
      const items = await api.listGoogleCalendars();
      setCalendarList(items);
      setDraft((prev) => {
        if (prev.calendarId.trim() && items.some((c) => c.id === prev.calendarId.trim())) {
          return prev;
        }
        const preferred = items.find((c) => !c.primary) ?? items.find((c) => c.primary) ?? items[0];
        return preferred ? { ...prev, calendarId: preferred.id } : prev;
      });
    } catch (error) {
      setCalendarError(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }, []);

  // Al entrar al paso de calendario con Google conectado, cargar la lista automáticamente.
  useEffect(() => {
    if (stage !== 'calendar' || googleState !== 'connected') return;
    if (calendarList !== null || calendarError !== null || busy !== null) return;
    void loadCalendars();
  }, [stage, googleState, calendarList, calendarError, busy, loadCalendars]);

  // Si el usuario vuelve del navegador tras autorizar Google, detectar conexión sola.
  useEffect(() => {
    const onFocus = (): void => {
      if (busy !== null) return;
      void refreshGoogleStatus().then((connected) => {
        if (connected && stage === 'calendar' && calendarList === null) {
          void loadCalendars();
        }
      });
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [busy, calendarList, loadCalendars, refreshGoogleStatus, stage]);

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
      notify.warning(
        'Falta un dato en este paso',
        checks[stage].issues[0]?.message ?? 'Revisa el aviso amarillo abajo para continuar.',
      );
      return;
    }
    const next = FIRST_RUN_STEPS[stepIndex + 1];
    if (next) setStage(next.id);
  }

  function addService(): void {
    patchDraft({ services: [...draft.services, createEmptyServiceDraft()] });
  }

  function applyServicePreset(preset: { name: string; durationMinutes: number; price: number }): void {
    const alreadyExists = draft.services.some(
      (srv) => srv.name.trim().toLowerCase() === preset.name.toLowerCase(),
    );
    if (alreadyExists) {
      notify.info('Ya está en tu lista', `«${preset.name}» ya fue agregado. Puedes ajustar su precio o minutos.`);
      return;
    }
    const emptySlotIndex = draft.services.findIndex((srv) => !srv.name.trim());
    if (emptySlotIndex >= 0) {
      const next = draft.services.map((srv, idx) =>
        idx === emptySlotIndex
          ? {
              ...srv,
              name: preset.name,
              durationMinutes: preset.durationMinutes,
              price: preset.price,
            }
          : srv,
      );
      patchDraft({ services: next });
    } else {
      patchDraft({
        services: [
          ...draft.services,
          {
            ...createEmptyServiceDraft(),
            name: preset.name,
            durationMinutes: preset.durationMinutes,
            price: preset.price,
          },
        ],
      });
    }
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
      notify.info(
        'Abriendo tu navegador…',
        'Elige tu cuenta Gmail y acepta los permisos de Google Calendar.',
      );
      await api.connectGoogle();
      setGoogleState('connected');
      notify.success(
        '¡Cuenta de Google conectada!',
        'Excelente. Ahora elige o crea con un clic la agenda de tu negocio.',
      );
      setCalendarList(null);
      setCalendarError(null);
    } catch (error) {
      await refreshGoogleStatus();
      notify.error('No se completó la conexión con Google', errorMessage(error));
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
      const refreshed = await api.listGoogleCalendars().catch(() => null);
      if (refreshed) setCalendarList(refreshed);
      notify.success(
        'Agenda creada y seleccionada',
        `Se creó «${summary}» en tu Google Calendar. Ya puedes continuar.`,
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
        'Revisa este paso antes de terminar',
        firstRunStepChecks(draft)[failing].issues[0]?.message ??
          'Completa los datos pendientes antes de guardar.',
      );
      return;
    }

    if (startRuntime && googleState !== 'connected') {
      setStage('calendar');
      notify.warning(
        'Primero conecta tu cuenta de Google',
        'Para encender Seresta necesito permiso de Google Calendar, o elige «Guardar e ir al panel».',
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
    if (namedBarbers.length > 0 && googleState === 'connected') {
      try {
        const ensured = await api.ensureBarberCalendars();
        await props.onReloadConfig();
        if (!ensured.ok) {
          pending =
            ensured.error ?? 'No se pudieron crear todos los calendarios individuales del equipo.';
        }
      } catch (error) {
        pending = `Tu negocio se guardó, pero quedaron pendientes las agendas individuales: ${errorMessage(error)}`;
      }
    } else if (namedBarbers.length > 0 && googleState !== 'connected') {
      pending = `Recuerda conectar Google Calendar y pulsar «Crear calendarios faltantes» en la sección «${staffPluralCap}».`;
    }

    setBusy(null);
    if (pending) {
      notify.warning('Configuración guardada con un recordatorio', pending);
    }
    props.onFinish({
      startRuntime,
      businessName: draft.name.trim() || 'tu negocio',
    });
  }

  function selectedCalendarLabel(): string {
    const id = draft.calendarId.trim();
    if (!id) return 'Sin calendario seleccionado';
    const found = calendarList?.find((c) => c.id === id);
    if (found) {
      return `${found.summary}${found.primary ? ' (principal de tu Gmail)' : ''}`;
    }
    return id;
  }

  function renderIssues() {
    if (stage === 'welcome' || !attempted.has(stage) || checks[stage].ok) return null;
    return (
      <div class="inline-callout" role="alert">
        <div class="inline-callout-head">
          <IconAlertTriangle size={18} aria-hidden="true" />
          <strong>Falta ajustar esto para avanzar</strong>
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
      case 'business': {
        const profile = getUiBusinessProfile(draft.businessType);
        const showCustomLabel = draft.businessType === 'otro';
        return (
          <div class="editor-stack">
            <div class="surface-card">
              <div class="surface-card-body form-grid-2">
                <label class="field field-full">
                  <span class="field-label">Tipo de negocio *</span>
                  <select
                    class="input"
                    value={draft.businessType}
                    onChange={(e) => {
                      const nextType = e.currentTarget.value;
                      const next = getUiBusinessProfile(nextType);
                      const patch: Partial<BusinessFormDraft> = { businessType: nextType };
                      // Si los servicios siguen siendo los sugeridos por defecto, precargar los del nuevo rubro.
                      const currentNames = new Set(draft.services.map((s) => s.name.trim().toLowerCase()).filter(Boolean));
                      const profileNames = new Set(getUiBusinessProfile(draft.businessType).suggestedServices.map((s) => s.name.toLowerCase()));
                      const looksDefault = currentNames.size === 0 || [...currentNames].every((n) => profileNames.has(n));
                      if (looksDefault) {
                        patch.services = next.suggestedServices.map((s) => ({ ...createEmptyServiceDraft(), name: s.name, durationMinutes: s.durationMinutes, price: s.price }));
                      }
                      if (nextType !== 'otro') {
                        patch.staffLabelSingular = '';
                        patch.staffLabelPlural = '';
                      }
                      patchDraft(patch);
                    }}
                  >
                    {UI_BUSINESS_PROFILES.map((option) => (
                      <option key={option.type} value={option.type}>{option.displayName}</option>
                    ))}
                  </select>
                  <span class="field-hint">Esto adapta los servicios sugeridos y el nombre del equipo en la app.</span>
                </label>

                {showCustomLabel && (
                  <>
                    <label class="field">
                      <span class="field-label">¿Cómo llamas a quien atiende? (singular) *</span>
                      <input
                        type="text"
                        class="input"
                        placeholder="Ej: terapeuta"
                        value={draft.staffLabelSingular}
                        onInput={(e) => patchDraft({ staffLabelSingular: e.currentTarget.value })}
                      />
                    </label>
                    <label class="field">
                      <span class="field-label">Plural *</span>
                      <input
                        type="text"
                        class="input"
                        placeholder="Ej: terapeutas"
                        value={draft.staffLabelPlural}
                        onInput={(e) => patchDraft({ staffLabelPlural: e.currentTarget.value })}
                      />
                    </label>
                  </>
                )}

                <label class="field">
                  <span class="field-label">Nombre de tu negocio *</span>
                  <input
                    type="text"
                    class="input"
                    placeholder={draft.businessType === 'barberia' ? 'Ej: Barbería El Corte' : `Ej: ${profile.displayName} Centro`}
                    value={draft.name}
                    onInput={(e) => patchDraft({ name: e.currentTarget.value })}
                  />
                  <span class="field-hint">
                    Con este nombre saludaré a tus clientes cuando escriban por WhatsApp.
                  </span>
                </label>

                <label class="field">
                  <span class="field-label">Número de WhatsApp del negocio *</span>
                  <input
                    type="tel"
                    class="input"
                    placeholder="Ej: +57 300 111 2233"
                    value={draft.whatsappNumber}
                    onInput={(e) => patchDraft({ whatsappNumber: e.currentTarget.value })}
                    onBlur={() =>
                      patchDraft({ whatsappNumber: normalizeWhatsappDigits(draft.whatsappNumber) })
                    }
                  />
                  <span class="field-hint">
                    Incluye el código de tu país (ej. <strong>57</strong> en Colombia, <strong>52</strong> en México).
                  </span>
                </label>

                <label class="field field-full">
                  <span class="field-label">País / Zona horaria *</span>
                  <select
                    class="input"
                    value={draft.timeZone}
                    onChange={(e) => patchDraft({ timeZone: e.currentTarget.value })}
                  >
                    {timezoneOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <span class="field-hint">
                    La detecté automáticamente de tu computador para calcular bien “hoy” y “mañana”.
                  </span>
                </label>
              </div>
            </div>

            <details class="advanced-details">
              <summary>¿Tu ciudad no aparece en la lista? Escribir zona horaria manualmente</summary>
              <div class="advanced-details-body">
                <label class="field">
                  <span class="field-label">Zona horaria IANA</span>
                  <input
                    type="text"
                    class="input"
                    placeholder="Ej: America/Bogota"
                    value={draft.timeZone}
                    onInput={(e) => patchDraft({ timeZone: e.currentTarget.value })}
                  />
                </label>
              </div>
            </details>
          </div>
        );
      }
      case 'services': {
        const profile = getUiBusinessProfile(draft.businessType);
        const presets = profile.suggestedServices;
        return (
          <div class="editor-stack">
            <div class="surface-card">
              <div class="surface-card-body editor-stack">
                <div>
                  <span class="field-label">Agregar servicios sugeridos para {profile.displayName.toLowerCase()}</span>
                  <p class="field-hint">
                    Toca cualquiera para sumarlo a tu catálogo y luego ajusta su precio o duración si quieres:
                  </p>
                </div>
                <div class="chip-selector">
                  {presets.map((preset) => {
                    const added = draft.services.some(
                      (s) => s.name.trim().toLowerCase() === preset.name.toLowerCase(),
                    );
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        class={`chip-option ${added ? 'is-selected' : ''}`}
                        onClick={() => applyServicePreset(preset)}
                      >
                        {added ? (
                          <IconCheck size={14} aria-hidden="true" />
                        ) : (
                          <IconPlus size={14} aria-hidden="true" />
                        )}
                        <span>
                          {preset.name} ({preset.durationMinutes} min)
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {draft.services.map((service, index) => (
              <div class="service-editor-card" key={service.uid}>
                <div class="first-run-service-grid">
                  <label class="field">
                    <span class="field-label">Nombre del servicio #{index + 1} *</span>
                    <input
                      type="text"
                      class="input"
                      placeholder="Ej: Corte clásico"
                      value={service.name}
                      onInput={(e) => updateService(service.uid, { name: e.currentTarget.value })}
                    />
                  </label>

                  <label class="field">
                    <span class="field-label">Duración (minutos) *</span>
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
                    <span class="field-label">Precio (opcional)</span>
                    <input
                      type="number"
                      min={0}
                      step={500}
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
                Agregar otro servicio personalizado
              </button>
            </div>
          </div>
        );
      }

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
            <div class="wizard-choice-banner">
              <div class="wizard-choice-info">
                {draft.barbers.length === 0 ? (
                  <>
                    <IconUserCheck size={22} aria-hidden="true" />
                    <div>
                      <strong>Modo actual: Atiendo solo yo (1 agenda general)</strong>
                      <p class="field-hint">
                        Si trabajas solo, no hace falta agregar a nadie: pulsa «Continuar». Si hay más{' '}
                        {staffPlural}, agrégalos con el botón de la derecha.
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <IconUsers size={22} aria-hidden="true" />
                    <div>
                      <strong>
                        Equipo: {draft.barbers.length}{' '}
                        {draft.barbers.length === 1 ? staffSingular : staffPlural}
                      </strong>
                      <p class="field-hint">
                        Cada {staffSingular} tendrá su propio calendario en Google para poder atender
                        clientes a la misma hora sin cruzarse.
                      </p>
                    </div>
                  </>
                )}
              </div>
              <button type="button" class="btn btn-primary btn-sm" onClick={addBarber}>
                <IconUserPlus size={16} aria-hidden="true" />
                Agregar {staffSingular}
              </button>
            </div>

            {draft.barbers.map((barber, index) => (
              <div class="service-editor-card" key={barber.uid}>
                <div class="first-run-team-grid">
                  <label class="field">
                    <span class="field-label">
                      Nombre visible — {staffSingular} #{index + 1} *
                    </span>
                    <input
                      type="text"
                      class="input"
                      placeholder="Ej: Carlos"
                      value={barber.name}
                      onInput={(e) => updateBarber(barber.uid, { name: e.currentTarget.value })}
                    />
                  </label>

                  <label class="field">
                    <span class="field-label">Su correo Gmail para ver citas en su celular (opcional)</span>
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
                    title={`Quitar ${staffSingular}`}
                    aria-label={`Quitar ${staffSingular} ${barber.name || index + 1}`}
                    onClick={() => removeBarber(barber.uid)}
                  >
                    <IconTrash size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        );

      case 'calendar':
        return (
          <div class="editor-stack">
            {googleState !== 'connected' ? (
              <div class="surface-card">
                <div class="surface-card-header">
                  <div class="btn-row">
                    <IconPlugConnected size={20} aria-hidden="true" />
                    <h3 class="surface-card-title">Paso A · Conecta tu correo Gmail con Seresta</h3>
                  </div>
                  <span class="status-pill tone-warning">
                    {googleState === 'checking' ? 'Comprobando…' : 'Falta conectar'}
                  </span>
                </div>
                <div class="surface-card-body editor-stack">
                  <GoogleCalendarAuthGuide />
                  <div class="btn-row">
                    <button
                      type="button"
                      class="btn btn-primary btn-lg"
                      disabled={busy !== null}
                      onClick={() => void handleConnectGoogle()}
                    >
                      <IconPlugConnected size={18} aria-hidden="true" />
                      {busy === 'google'
                        ? 'Completa el permiso en tu navegador…'
                        : 'Conectar mi cuenta de Google'}
                    </button>
                    <button
                      type="button"
                      class="btn btn-ghost"
                      disabled={busy !== null}
                      onClick={() => void refreshGoogleStatus()}
                    >
                      <IconRefresh size={16} aria-hidden="true" />
                      Ya autoricé, comprobar de nuevo
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div class="first-run-selected">
                  <IconCircleCheck size={19} aria-hidden="true" />
                  <div class="first-run-selected-copy">
                    <strong>¡Cuenta de Google conectada!</strong>
                    <span>
                      {namedBarbers.length > 0
                        ? `Al guardar al final, también crearé automáticamente una agenda individual para: ${namedBarbers.join(', ')}.`
                        : 'Ahora crea una agenda limpia en un clic o elige una de las que ya tienes abajo.'}
                    </span>
                  </div>
                  <button
                    type="button"
                    class="btn btn-sm btn-ghost"
                    disabled={busy !== null}
                    onClick={() => void handleConnectGoogle()}
                  >
                    Cambiar cuenta
                  </button>
                </div>

                <div class="surface-card">
                  <div class="surface-card-header">
                    <div>
                      <h3 class="surface-card-title">
                        Opción recomendada: crear una agenda nueva exclusiva para tus citas
                      </h3>
                      <p class="surface-card-meta">
                        Así no mezclas las citas del negocio con recordatorios personales de tu Gmail.
                      </p>
                    </div>
                  </div>
                  <div class="surface-card-body">
                    <div class="form-grid-2">
                      <label class="field">
                        <span class="field-label">Nombre para tu nueva agenda</span>
                        <input
                          type="text"
                          class="input"
                          placeholder={`${draft.name.trim() || 'Mi negocio'} - Citas`}
                          value={newCalendarName}
                          onInput={(e) => setNewCalendarName(e.currentTarget.value)}
                        />
                      </label>
                      <div class="field wizard-field-action">
                        <button
                          type="button"
                          class="btn btn-primary"
                          disabled={busy !== null}
                          onClick={() => void handleCreateCalendar()}
                        >
                          <IconCalendarPlus size={17} aria-hidden="true" />
                          {busy === 'create-calendar'
                            ? 'Creando agenda…'
                            : 'Crear y seleccionar esta agenda'}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div class="surface-card">
                  <div class="surface-card-header">
                    <div>
                      <h3 class="surface-card-title">O usar una agenda que ya existe en tu cuenta</h3>
                      <p class="surface-card-meta">
                        Marca con un clic cuál calendario quieres dejar vinculado al negocio:
                      </p>
                    </div>
                    <button
                      type="button"
                      class="btn btn-sm btn-ghost"
                      disabled={busy !== null}
                      onClick={() => void loadCalendars()}
                    >
                      <IconRefresh size={15} aria-hidden="true" />
                      Actualizar lista
                    </button>
                  </div>
                  <div class="surface-card-body">
                    {busy === 'calendars' && <p class="field-hint">Buscando tus calendarios en Google…</p>}
                    {calendarError && (
                      <div class="inline-callout" role="alert">
                        <div class="inline-callout-head">
                          <IconAlertTriangle size={18} aria-hidden="true" />
                          <strong>No pude leer tus calendarios</strong>
                        </div>
                        <p class="field-hint">{calendarError}</p>
                      </div>
                    )}
                    {calendarList && calendarList.length === 0 && (
                      <p class="field-hint">
                        No encontré calendarios editables en esta cuenta. Usa el botón de arriba para crear uno nuevo.
                      </p>
                    )}
                    {calendarList && calendarList.length > 0 && (
                      <div class="editor-stack">
                        {calendarList.map((calendar) => {
                          const selected = draft.calendarId === calendar.id;
                          return (
                            <label
                              key={calendar.id}
                              class={`first-run-option ${selected ? 'is-selected' : ''}`}
                            >
                              <input
                                type="radio"
                                name="first-run-calendar"
                                checked={selected}
                                onChange={() => patchDraft({ calendarId: calendar.id })}
                              />
                              <div class="first-run-option-copy">
                                <strong>{calendar.summary}</strong>
                                <span class="field-hint">
                                  {calendar.primary
                                    ? 'Calendario principal de tu correo Gmail'
                                    : 'Agenda secundaria'}
                                </span>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            <details class="advanced-details">
              <summary>Opción técnica avanzada: pegar un ID de calendario manualmente</summary>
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
                    Solo si alguien de soporte te dio el identificador exacto de un calendario existente.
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
              <div class="surface-card-header">
                <h3 class="surface-card-title">Resumen de tu configuración</h3>
                <span class="status-pill tone-success">Listo para guardar</span>
              </div>
              <div class="surface-card-body first-run-summary">
                {renderSummaryRow(
                  'Negocio y WhatsApp',
                  draft.name.trim() || 'Sin nombre',
                  `+${normalizeWhatsappDigits(draft.whatsappNumber)} · ${draft.timeZone.trim()}`,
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
                {renderSummaryRow('Horario general', summarizeWeeklyHours(draft), '', 'hours')}
                {renderSummaryRow(
                  `Equipo de ${staffPlural}`,
                  namedBarbers.length === 0
                    ? 'Atiendo solo yo (agenda general)'
                    : `${namedBarbers.join(' · ')} (se creará 1 agenda por ${staffSingular})`,
                  '',
                  'team',
                )}
                {renderSummaryRow(
                  'Google Calendar',
                  selectedCalendarLabel(),
                  googleState === 'connected'
                    ? 'Cuenta Gmail autorizada y conectada'
                    : 'Pendiente de autorizar cuenta Gmail en el navegador',
                  'calendar',
                )}
              </div>
            </div>

            {googleState !== 'connected' && (
              <div class="inline-callout" role="status">
                <div class="inline-callout-head">
                  <IconAlertTriangle size={18} aria-hidden="true" />
                  <strong>Aún no has autorizado tu cuenta de Google en el navegador</strong>
                </div>
                <p class="field-hint">
                  Para poder encender Seresta ahora mismo necesitas conectar tu Gmail. También puedes guardar
                  tus datos e ir al panel principal para conectarlo más tarde.
                </p>
                <div class="btn-row">
                  <button
                    type="button"
                    class="btn btn-sm btn-primary"
                    disabled={busy !== null}
                    onClick={() => void handleConnectGoogle()}
                  >
                    <IconPlugConnected size={15} aria-hidden="true" />
                    {busy === 'google' ? 'Esperando navegador…' : 'Conectar Google ahora'}
                  </button>
                </div>
              </div>
            )}

            <div class="surface-card">
              <div class="surface-card-header">
                <div class="btn-row">
                  <IconBrandWhatsapp size={20} aria-hidden="true" />
                  <h3 class="surface-card-title">
                    ¿Cómo conectarás el WhatsApp del celular al encender Seresta?
                  </h3>
                </div>
              </div>
              <div class="surface-card-body">
                <WhatsAppQrStepsGuide />
              </div>
            </div>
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
          Cambiar
        </button>
      </div>
    );
  }

  const activeMascot =
    stage === 'calendar' && googleState === 'connected'
      ? 'feliz'
      : (currentStep?.mascot ?? 'saludo');

  return (
    <div
      class="first-run-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Asistente de bienvenida de Seresta"
    >
      <div class="first-run-card first-run-wizard">
        {stage === 'welcome' ? (
          <div class="wizard-welcome-wrap">
            <div class="wizard-brand-bar">
              <img class="wizard-brand-logo" src="./assets/seresta-logo.svg" alt="Seresta" />
              <span class="status-pill tone-info">Configuración guiada · 3 minutos</span>
            </div>

            <SerestaDialogueCard
              mascot="saludo"
              poseKey="wizard-welcome"
              title="¡Hola! Soy Seresta, la recepcionista virtual de tu negocio"
              badge="Bienvenida"
              message="No necesitas saber de computación: yo te acompaño paso a paso para dejar listas tus citas por WhatsApp y tu agenda en Google Calendar. Cuando terminemos (o si prefieres explorar antes), te haré un recorrido iluminando cada botón."
            />

            <div class="wizard-pillar-grid">
              <div class="wizard-pillar-card">
                <div class="wizard-pillar-icon">
                  <IconCut size={20} aria-hidden="true" />
                </div>
                <div>
                  <strong>1. Tu local y servicios</strong>
                  <p>Cómo se llama tu negocio, qué servicios ofreces y cuántos minutos dura cada uno.</p>
                </div>
              </div>

              <div class="wizard-pillar-card">
                <div class="wizard-pillar-icon">
                  <IconClock size={20} aria-hidden="true" />
                </div>
                <div>
                  <strong>2. Tus horarios reales</strong>
                  <p>Qué días abres y a qué hora, incluyendo tu descanso de almuerzo si cierras al mediodía.</p>
                </div>
              </div>

              <div class="wizard-pillar-card">
                <div class="wizard-pillar-icon">
                  <IconCalendarCheck size={20} aria-hidden="true" />
                </div>
                <div>
                  <strong>3. Agenda en tu Gmail</strong>
                  <p>Conectamos Google Calendar en 3 clics para que tú y tu equipo vean las citas en su celular.</p>
                </div>
              </div>

              <div class="wizard-pillar-card">
                <div class="wizard-pillar-icon">
                  <IconBrandWhatsapp size={20} aria-hidden="true" />
                </div>
                <div>
                  <strong>4. WhatsApp con código QR</strong>
                  <p>Funciona como WhatsApp Web: escaneas un QR con el celular del negocio sin perder tus chats.</p>
                </div>
              </div>
            </div>

            <div class="wizard-welcome-footer">
              <button
                type="button"
                class="btn btn-primary btn-lg"
                onClick={() => setStage('business')}
              >
                <IconSparkles size={18} aria-hidden="true" />
                Comenzar configuración guiada
              </button>
              <button type="button" class="btn btn-ghost" onClick={props.onDismiss}>
                Configurar después y ver recorrido
              </button>
            </div>
          </div>
        ) : (
          <>
            <div class="first-run-wizard-head">
              <div class="wizard-head-left">
                <img
                  class="wizard-head-isotipo"
                  src="./assets/seresta-isotipo.svg"
                  alt=""
                  aria-hidden="true"
                />
                <div>
                  <p class="wizard-eyebrow">
                    Paso {stepIndex + 1} de {FIRST_RUN_STEPS.length} · Configuración inicial
                  </p>
                  <h1 class="first-run-title first-run-step-title">{currentStep?.title}</h1>
                </div>
              </div>
              <button
                type="button"
                class="btn btn-sm btn-ghost"
                disabled={busy !== null}
                onClick={props.onDismiss}
              >
                Configurar después
              </button>
            </div>

            <div class="wizard-progress-track" aria-hidden="true">
              <div class={`wizard-progress-fill step-${stepIndex + 1}`} />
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
              {currentStep && (
                <SerestaDialogueCard
                  mascot={activeMascot}
                  poseKey={`wizard-${stage}-${googleState}`}
                  title={
                    stage === 'calendar' && googleState === 'connected'
                      ? '¡Perfecto! Ya tengo acceso a tu Google Calendar'
                      : currentStep.serestaTipTitle
                  }
                  badge={`Paso ${stepIndex + 1} de ${FIRST_RUN_STEPS.length}`}
                  message={
                    stage === 'calendar' && googleState === 'connected'
                      ? 'Te recomiendo pulsar «Crear y seleccionar esta agenda» para dejar un calendario limpio exclusivo de citas, o elegir abajo uno que ya tengas.'
                      : currentStep.serestaTip
                  }
                />
              )}

              {renderStepBody()}
              {renderIssues()}
            </div>

            <div class="first-run-footer">
              <button
                type="button"
                class="btn btn-ghost"
                disabled={busy !== null}
                onClick={goBack}
              >
                <IconChevronLeft size={16} aria-hidden="true" />
                Anterior
              </button>

              <div class="btn-row">
                {stage === 'review' ? (
                  <>
                    <button
                      type="button"
                      class="btn"
                      disabled={busy !== null}
                      onClick={() => void handleFinish(false)}
                    >
                      Guardar e ir al panel
                    </button>
                    <button
                      type="button"
                      class="btn btn-start-solid btn-lg"
                      disabled={busy !== null}
                      onClick={() => void handleFinish(true)}
                    >
                      <IconPlayerPlay size={17} aria-hidden="true" />
                      {busy === 'save' ? 'Guardando…' : 'Guardar y encender Seresta'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    class="btn btn-primary btn-lg"
                    disabled={busy !== null}
                    onClick={goNext}
                  >
                    Siguiente paso
                    <IconChevronRight size={17} aria-hidden="true" />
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
