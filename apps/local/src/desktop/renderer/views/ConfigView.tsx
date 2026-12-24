import { IconCheck, IconDeviceFloppy, IconPlus, IconTrash } from '@tabler/icons-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, errorMessage } from '../api.js';
import type { RuntimeUiState } from '../api.js';
import { HoursEditor } from '../components/HoursEditor.js';
import { SerestaCompanion } from '../components/SerestaCompanion.js';
import {
  COMMON_TIMEZONES,
  configToFormDraft,
  createEmptyServiceDraft,
  formDraftToConfig,
} from '../config-model.js';
import { UI_BUSINESS_PROFILES, getUiBusinessProfile } from '../business-profile-ui.js';
import type { BusinessFormDraft, JsonObject, ServiceDraft } from '../config-model.js';
import { confirmAction, notify } from '../notify.js';

export type ConfigTab = 'general' | 'services' | 'hours';

export interface ConfigViewProps {
  config: JsonObject | undefined;
  runtimeState: RuntimeUiState;
  activeTab: ConfigTab;
  autoAddService: boolean;
  onTabChange(tab: ConfigTab): void;
  onConsumeAutoAddService(): void;
  onDirtyChange(dirty: boolean): void;
  onSaveConfig(next: JsonObject): Promise<void>;
  onStartTour(): void;
  onCelebrate(title: string, subtitle: string): void;
}

export function ConfigView(props: ConfigViewProps) {
  const [draft, setDraft] = useState<BusinessFormDraft>(() => configToFormDraft(props.config));
  const [highlightedServiceUid, setHighlightedServiceUid] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<'validate' | 'save' | null>(null);

  const servicesContainerRef = useRef<HTMLElement | null>(null);
  const pendingServiceFocusUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (!dirty) {
      setDraft(configToFormDraft(props.config));
    }
  }, [props.config, dirty]);

  useEffect(() => {
    if (props.autoAddService) {
      appendAndFocusService();
      props.onConsumeAutoAddService();
    }
  }, [props.autoAddService]);

  useEffect(() => {
    const targetUid = pendingServiceFocusUidRef.current;
    if (!targetUid || !servicesContainerRef.current) return;
    const card = servicesContainerRef.current.querySelector<HTMLElement>(
      `[data-service-uid="${targetUid}"]`,
    );
    if (!card) return;

    pendingServiceFocusUidRef.current = null;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const nameInput = card.querySelector<HTMLInputElement>('[data-focus-role="service-name"]');
    nameInput?.focus({ preventScroll: true });

    const timer = window.setTimeout(() => {
      setHighlightedServiceUid((prev) => (prev === targetUid ? null : prev));
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [draft.services]);

  function appendAndFocusService(): void {
    const created = createEmptyServiceDraft();
    pendingServiceFocusUidRef.current = created.uid;
    setHighlightedServiceUid(created.uid);
    setDraft((prev) => ({
      ...prev,
      services: [...prev.services, created],
    }));
    markDirty(true);
    notify.info(
      'Nueva tarjeta de servicio creada',
      'Escribe el nombre y duración del servicio, y pulsa «Guardar configuración».',
    );
  }

  function markDirty(nextDirty: boolean): void {
    setDirty(nextDirty);
    props.onDirtyChange(nextDirty);
  }

  function patchDraft(patch: Partial<BusinessFormDraft>): void {
    setDraft((prev) => ({ ...prev, ...patch }));
    markDirty(true);
  }

  function updateService(uid: string, patch: Partial<ServiceDraft>): void {
    setDraft((prev) => ({
      ...prev,
      services: prev.services.map((srv) => (srv.uid === uid ? { ...srv, ...patch } : srv)),
    }));
    markDirty(true);
  }

  async function removeService(service: ServiceDraft): Promise<void> {
    if (draft.services.length <= 1) {
      notify.warning(
        'Debe existir al menos un servicio',
        'Edita este servicio en lugar de quitarlo.',
      );
      return;
    }
    if (service.originalId && service.name.trim()) {
      const confirmed = await confirmAction({
        title: `¿Eliminar el servicio «${service.name}»?`,
        text: 'Si solo deseas pausarlo temporalmente, puedes desmarcar «Activo». ¿Confirmas quitarlo del catálogo?',
        confirmText: 'Sí, quitar servicio',
        cancelText: 'Conservar',
        tone: 'danger',
      });
      if (!confirmed) return;
    }
    setDraft((prev) => ({
      ...prev,
      services: prev.services.filter((srv) => srv.uid !== service.uid),
    }));
    markDirty(true);
  }

  function handleDiscard(): void {
    setDraft(configToFormDraft(props.config));
    markDirty(false);
    notify.info('Cambios descartados', 'Se restauró la configuración guardada.');
  }

  function buildPayload(): JsonObject {
    // Mantenemos intacta la lista actual de barberos guardada al editar desde Configuración.
    const latestBarbers = configToFormDraft(props.config).barbers;
    return formDraftToConfig({ ...draft, barbers: latestBarbers }, props.config);
  }

  async function handleValidate(): Promise<void> {
    if (busy) return;
    setBusy('validate');
    try {
      const payload = buildPayload();
      const result = await api.validateConfig(payload);
      if (result.valid) {
        notify.success('Configuración válida', 'Todos los datos cumplen las reglas. Ya puedes guardar.');
      } else {
        notify.error('Revisa un dato antes de guardar', result.error ?? 'La configuración tiene errores.');
      }
    } catch (error) {
      notify.error('No se pudo validar', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function handleSave(): Promise<void> {
    if (busy) return;
    setBusy('save');
    try {
      const payload = buildPayload();
      await props.onSaveConfig(payload);
      markDirty(false);
      props.onCelebrate(
        '¡Configuración guardada!',
        'Tus servicios y horarios quedaron listos.',
      );
      if (props.runtimeState === 'ready') {
        notify.success(
          'Configuración guardada',
          'Reinicia Seresta desde Inicio cuando quieras que el bot tome los nuevos servicios u horarios.',
        );
      } else {
        notify.success('Configuración guardada', 'Todo listo para iniciar Seresta cuando quieras.');
      }
    } catch (error) {
      notify.error('No se pudo guardar la configuración', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div class="view-container">
      <header class="view-header">
        <div>
          <h1 class="view-title">Configuración del negocio</h1>
          <p class="view-subtitle">
            Datos principales, catálogo de servicios y horarios generales de atención.
          </p>
        </div>
      </header>

      <SerestaCompanion section="config" onStartTour={props.onStartTour} />

      <div class="subtabs" data-tour="config-tabs" role="tablist" aria-label="Secciones de configuración">
        <button
          type="button"
          role="tab"
          aria-selected={props.activeTab === 'general'}
          class={`subtab-btn ${props.activeTab === 'general' ? 'is-active' : ''}`}
          onClick={() => props.onTabChange('general')}
        >
          Datos del negocio
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={props.activeTab === 'services'}
          class={`subtab-btn ${props.activeTab === 'services' ? 'is-active' : ''}`}
          onClick={() => props.onTabChange('services')}
        >
          Servicios ({draft.services.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={props.activeTab === 'hours'}
          class={`subtab-btn ${props.activeTab === 'hours' ? 'is-active' : ''}`}
          onClick={() => props.onTabChange('hours')}
        >
          Horarios de atención
        </button>
      </div>

      {/* Pestaña 1: Datos del negocio */}
      {props.activeTab === 'general' && (
        <section class="surface-card">
          <div class="surface-card-header">
            <h2 class="surface-card-title">Información general</h2>
          </div>
          <div class="surface-card-body editor-stack">
            <div class="form-grid-2">
              <label class="field field-full">
                <span class="field-label">Tipo de negocio *</span>
                <select
                  class="input"
                  value={draft.businessType}
                  onChange={(e) => patchDraft({ businessType: e.currentTarget.value, ...(e.currentTarget.value !== 'otro' ? { staffLabelSingular: '', staffLabelPlural: '' } : {}) })}
                >
                  {UI_BUSINESS_PROFILES.map((option) => (
                    <option key={option.type} value={option.type}>{option.displayName}</option>
                  ))}
                </select>
                <span class="field-hint">Adapta el nombre del equipo y los servicios sugeridos al rubro.</span>
              </label>

              {draft.businessType === 'otro' && (
                <>
                  <label class="field">
                    <span class="field-label">Profesional (singular)</span>
                    <input type="text" class="input" placeholder="Ej: terapeuta" value={draft.staffLabelSingular} onInput={(e) => patchDraft({ staffLabelSingular: e.currentTarget.value })} />
                  </label>
                  <label class="field">
                    <span class="field-label">Profesional (plural)</span>
                    <input type="text" class="input" placeholder="Ej: terapeutas" value={draft.staffLabelPlural} onInput={(e) => patchDraft({ staffLabelPlural: e.currentTarget.value })} />
                  </label>
                </>
              )}

              <label class="field">
                <span class="field-label">Nombre del negocio *</span>
                <input
                  type="text"
                  class="input"
                  placeholder={`Ej: ${getUiBusinessProfile(draft.businessType).displayName} Central`}
                  value={draft.name}
                  onInput={(e) => patchDraft({ name: e.currentTarget.value })}
                />
                <span class="field-hint">Así saludará Seresta a tus clientes por WhatsApp.</span>
              </label>

              <label class="field">
                <span class="field-label">Número de WhatsApp del negocio *</span>
                <input
                  type="text"
                  class="input"
                  placeholder="Ej: 573001112233"
                  value={draft.whatsappNumber}
                  onInput={(e) => patchDraft({ whatsappNumber: e.currentTarget.value })}
                />
                <span class="field-hint">Con código de país, sin espacios ni signos.</span>
              </label>

              <label class="field field-full">
                <span class="field-label">Zona horaria *</span>
                <input
                  type="text"
                  class="input"
                  list="seresta-timezones"
                  placeholder="Ej: America/Bogota"
                  value={draft.timeZone}
                  onInput={(e) => patchDraft({ timeZone: e.currentTarget.value })}
                />
                <datalist id="seresta-timezones">
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz} />
                  ))}
                </datalist>
                <span class="field-hint">
                  Define cómo calcula Seresta «hoy», «mañana» y el cierre de cada jornada.
                </span>
              </label>
            </div>

            <details class="advanced-details">
              <summary>Opciones avanzadas (identificador interno y calendario principal)</summary>
              <div class="advanced-details-body form-grid-2">
                <label class="field">
                  <span class="field-label">Identificador del negocio (ID)</span>
                  <input
                    type="text"
                    class="input"
                    placeholder="Se genera automáticamente a partir del nombre"
                    value={draft.businessId}
                    onInput={(e) => patchDraft({ businessId: e.currentTarget.value })}
                  />
                </label>

                <label class="field">
                  <span class="field-label">Calendario general / respaldo (Calendar ID)</span>
                  <input
                    type="text"
                    class="input"
                    placeholder="Opcional si ya usas calendarios individuales del equipo"
                    value={draft.calendarId}
                    onInput={(e) => patchDraft({ calendarId: e.currentTarget.value })}
                  />
                </label>
              </div>
            </details>
          </div>
        </section>
      )}

      {/* Pestaña 2: Servicios */}
      {props.activeTab === 'services' && (
        <section class="editor-stack" ref={servicesContainerRef}>
          <div class="surface-card">
            <div class="surface-card-header">
              <div>
                <h2 class="surface-card-title">Catálogo de servicios</h2>
                <p class="surface-card-meta">
                  Cada servicio define cuánto dura el bloque que Seresta reserva en el calendario.
                </p>
              </div>
              <button
                type="button"
                class="btn btn-primary btn-sm"
                onClick={appendAndFocusService}
              >
                <IconPlus size={16} aria-hidden="true" />
                Agregar servicio
              </button>
            </div>
          </div>

          {draft.services.map((service) => (
            <article
              key={service.uid}
              data-service-uid={service.uid}
              class={[
                'service-editor-card',
                service.active ? '' : 'is-inactive',
                highlightedServiceUid === service.uid ? 'is-newly-added' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <div class="service-editor-grid">
                <label class="field">
                  <span class="field-label">Nombre del servicio *</span>
                  <input
                    type="text"
                    class="input"
                    data-focus-role="service-name"
                    placeholder="Ej: Nombre del servicio"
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
                      updateService(service.uid, { durationMinutes: Number(e.currentTarget.value) })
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

                <label class="switch-row">
                  <input
                    type="checkbox"
                    checked={service.active}
                    onChange={(e) => updateService(service.uid, { active: e.currentTarget.checked })}
                  />
                  <span>Activo</span>
                </label>

                <button
                  type="button"
                  class="btn btn-sm btn-danger-ghost btn-icon"
                  title="Quitar servicio"
                  aria-label={`Quitar servicio ${service.name || ''}`}
                  onClick={() => void removeService(service)}
                >
                  <IconTrash size={16} aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      {/* Pestaña 3: Horarios */}
      {props.activeTab === 'hours' && (
        <section class="surface-card">
          <div class="surface-card-header">
            <div>
              <h2 class="surface-card-title">Horario semanal del negocio</h2>
              <p class="surface-card-meta">
                Activa los días que abren. Puedes agregar más de un tramo por día si cierran al mediodía.
              </p>
            </div>
          </div>
          <div class="surface-card-body">
            <HoursEditor
              value={draft.businessHours}
              onChange={(nextHours) => patchDraft({ businessHours: nextHours })}
            />
          </div>
        </section>
      )}

      {/* Barra fija de validación y guardado */}
      <div class="sticky-save-bar" data-tour="config-savebar">
        <span class={dirty ? 'text-warn' : 'text-muted'}>
          {dirty ? 'Tienes cambios sin guardar.' : 'Configuración sincronizada con el archivo guardado.'}
        </span>

        <div class="btn-row">
          {dirty && (
            <button
              type="button"
              class="btn btn-ghost"
              disabled={busy !== null}
              onClick={handleDiscard}
            >
              Descartar
            </button>
          )}
          <button
            type="button"
            class="btn"
            disabled={busy !== null}
            onClick={() => void handleValidate()}
          >
            <IconCheck size={17} aria-hidden="true" />
            {busy === 'validate' ? 'Validando…' : 'Validar'}
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={busy !== null}
            onClick={() => void handleSave()}
          >
            <IconDeviceFloppy size={17} aria-hidden="true" />
            {busy === 'save' ? 'Guardando…' : 'Guardar configuración'}
          </button>
        </div>
      </div>
    </div>
  );
}
