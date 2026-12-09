import {
  IconCalendar,
  IconCalendarPlus,
  IconChevronDown,
  IconChevronRight,
  IconChevronsDown,
  IconChevronsUp,
  IconChevronUp,
  IconDeviceFloppy,
  IconPlus,
  IconTrash,
  IconUserPlus,
} from '@tabler/icons-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, errorMessage } from '../api.js';
import type { RuntimeUiState } from '../api.js';
import { HoursEditor } from '../components/HoursEditor.js';
import { SerestaCompanion } from '../components/SerestaCompanion.js';
import {
  calendarLink,
  configToFormDraft,
  createEmptyBarberDraft,
  formDraftToConfig,
  slugify,
  WEEKDAYS,
} from '../config-model.js';
import type { BarberDraft, JsonObject } from '../config-model.js';
import { confirmAction, notify, openExternalCalendar } from '../notify.js';
import type { GoogleCalendarListItemDto } from '../api.js';

export interface BarbersViewProps {
  config: JsonObject | undefined;
  runtimeState: RuntimeUiState;
  autoAddBarber: boolean;
  onConsumeAutoAdd(): void;
  onDirtyChange(dirty: boolean): void;
  onSaveConfig(next: JsonObject): Promise<void>;
  onReloadConfig(): Promise<void>;
  onStartTour(): void;
  onCelebrate(title: string, subtitle: string): void;
}

function defaultExpandedSet(list: BarberDraft[]): Set<string> {
  // Si solo hay 1 barbero o alguno está sin nombre aún, abrirlo; si hay varios, iniciar compactos.
  if (list.length <= 1) {
    return new Set(list.map((b) => b.uid));
  }
  return new Set(list.filter((b) => !b.name.trim()).map((b) => b.uid));
}

function countOpenDays(barber: BarberDraft): number {
  return WEEKDAYS.filter((day) => barber.customHours[day.key].length > 0).length;
}

export function BarbersView(props: BarbersViewProps) {
  const [barbers, setBarbers] = useState<BarberDraft[]>(() => configToFormDraft(props.config).barbers);
  const [expandedUids, setExpandedUids] = useState<Set<string>>(() =>
    defaultExpandedSet(configToFormDraft(props.config).barbers),
  );
  const [openHoursUids, setOpenHoursUids] = useState<Set<string>>(() => new Set());
  const [highlightedUid, setHighlightedUid] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<'save' | 'ensure' | null>(null);
  const [calendarBusy, setCalendarBusy] = useState<string | null>(null);
  const [calendarList, setCalendarList] = useState<GoogleCalendarListItemDto[] | null>(null);
  const [calendarListForUid, setCalendarListForUid] = useState<string | null>(null);

  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const pendingFocusUidRef = useRef<string | null>(null);

  const catalogServices = configToFormDraft(props.config).services
    .map((srv, idx) => ({
      id: srv.id.trim() || srv.originalId || slugify(srv.name, `servicio-${idx + 1}`),
      name: srv.name.trim() || `Servicio ${idx + 1}`,
      active: srv.active,
    }))
    .filter((srv) => srv.name.trim() !== '');

  useEffect(() => {
    if (!dirty) {
      const next = configToFormDraft(props.config).barbers;
      setBarbers(next);
      setExpandedUids(defaultExpandedSet(next));
    }
  }, [props.config, dirty]);

  useEffect(() => {
    if (props.autoAddBarber) {
      appendAndFocusBarber();
      props.onConsumeAutoAdd();
    }
  }, [props.autoAddBarber]);

  // Cuando se crea una tarjeta nueva, desplazarse suavemente hacia ella y enfocar su campo Nombre.
  useEffect(() => {
    const targetUid = pendingFocusUidRef.current;
    if (!targetUid || !listContainerRef.current) return;
    const card = listContainerRef.current.querySelector<HTMLElement>(
      `[data-barber-uid="${targetUid}"]`,
    );
    if (!card) return;

    pendingFocusUidRef.current = null;
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const nameInput = card.querySelector<HTMLInputElement>('[data-focus-role="barber-name"]');
    nameInput?.focus({ preventScroll: true });

    const timer = window.setTimeout(() => {
      setHighlightedUid((prev) => (prev === targetUid ? null : prev));
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [barbers]);

  function markDirty(nextDirty: boolean): void {
    setDirty(nextDirty);
    props.onDirtyChange(nextDirty);
  }

  function appendAndFocusBarber(): void {
    const created = createEmptyBarberDraft();
    pendingFocusUidRef.current = created.uid;
    setHighlightedUid(created.uid);
    setBarbers((prev) => [...prev, created]);
    setExpandedUids((prev) => {
      const next = new Set(prev);
      next.add(created.uid);
      return next;
    });
    markDirty(true);
    notify.info(
      'Nueva tarjeta de barbero creada',
      'Escribe su nombre en la tarjeta resaltada y luego pulsa «Guardar barberos».',
    );
  }

  function toggleExpanded(uid: string): void {
    setExpandedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  }

  function toggleHoursScheduleOpen(uid: string, force?: boolean): void {
    setOpenHoursUids((prev) => {
      const next = new Set(prev);
      const shouldOpen = force ?? !next.has(uid);
      if (shouldOpen) next.add(uid);
      else next.delete(uid);
      return next;
    });
  }

  function expandAll(): void {
    setExpandedUids(new Set(barbers.map((b) => b.uid)));
  }

  function collapseAll(): void {
    setExpandedUids(new Set());
  }

  function updateBarber(uid: string, patch: Partial<BarberDraft>): void {
    setBarbers((prev) => prev.map((b) => (b.uid === uid ? { ...b, ...patch } : b)));
    markDirty(true);
  }

  function toggleBarberService(barber: BarberDraft, serviceId: string, checked: boolean): void {
    const nextIds = checked
      ? Array.from(new Set([...barber.serviceIds, serviceId]))
      : barber.serviceIds.filter((id) => id !== serviceId);
    updateBarber(barber.uid, { serviceIds: nextIds });
  }

  async function handleRemoveBarber(barber: BarberDraft): Promise<void> {
    if (barber.originalId) {
      const confirmed = await confirmAction({
        title: `¿Quitar a ${barber.name || barber.originalId} de la lista?`,
        text: 'Si solo quieres que deje de recibir nuevas citas conservando su registro en pantalla, es mejor desmarcar «Recibe citas». ¿Seguro que deseas quitarlo del borrador?',
        confirmText: 'Sí, quitar del borrador',
        cancelText: 'No, conservar',
        tone: 'danger',
      });
      if (!confirmed) return;
    }
    setBarbers((prev) => prev.filter((b) => b.uid !== barber.uid));
    markDirty(true);
    notify.info(
      `Se quitó a ${barber.name.trim() || 'el barbero'} del borrador`,
      'Recuerda pulsar «Guardar barberos» para confirmar el cambio.',
    );
  }

  function handleDiscard(): void {
    const reset = configToFormDraft(props.config).barbers;
    setBarbers(reset);
    setExpandedUids(defaultExpandedSet(reset));
    markDirty(false);
    notify.info('Cambios descartados', 'Se restauró la lista de barberos guardada.');
  }

  async function handleSave(): Promise<void> {
    if (busy) return;
    setBusy('save');
    try {
      const baseDraft = configToFormDraft(props.config);
      const mergedPayload = formDraftToConfig({ ...baseDraft, barbers }, props.config);
      await props.onSaveConfig(mergedPayload);
      markDirty(false);
      props.onCelebrate(
        '¡Equipo actualizado!',
        'Los datos de tus barberos quedaron guardados en Seresta.',
      );
      if (props.runtimeState === 'ready') {
        notify.success(
          'Barberos guardados correctamente',
          'Si agregaste barberos o cambiaste horarios, reinicia Seresta en Inicio para aplicar el nuevo catálogo.',
        );
      } else {
        notify.success('Barberos guardados correctamente', 'Los cambios ya quedaron registrados en tu negocio.');
      }
    } catch (error) {
      notify.error('No se pudieron guardar los barberos', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  function barberIdFor(barber: BarberDraft, index: number): string {
    return barber.originalId || barber.id.trim() || slugify(barber.name, `barbero-${index + 1}`);
  }

  async function handleLoadCalendars(uid: string): Promise<void> {
    if (calendarBusy) return;
    setCalendarBusy(`list:${uid}`);
    try {
      const items = await api.listGoogleCalendars();
      setCalendarList(items);
      setCalendarListForUid(uid);
      if (items.length === 0) {
        notify.info('No se encontraron calendarios', 'La cuenta no devolvió calendarios disponibles para vincular.');
      }
    } catch (error) {
      notify.error('No se pudieron cargar los calendarios', errorMessage(error));
    } finally {
      setCalendarBusy(null);
    }
  }

  async function handleLinkCalendar(barber: BarberDraft, index: number, calendarId: string): Promise<void> {
    if (calendarBusy) return;
    if (dirty) {
      notify.warning('Guarda los cambios primero', 'Antes de vincular un calendario, guarda los cambios pendientes de barberos.');
      return;
    }
    const id = barberIdFor(barber, index);
    setCalendarBusy(`link:${barber.uid}`);
    try {
      await api.linkBarberCalendar({ barberId: id, calendarId });
      await props.onReloadConfig();
      notify.success('Calendario vinculado', `Se vinculó el calendario al barbero ${barber.name || id}.`);
      setCalendarListForUid(null);
    } catch (error) {
      notify.error('No se pudo vincular el calendario', errorMessage(error));
    } finally {
      setCalendarBusy(null);
    }
  }

  async function handleRenameCalendar(barber: BarberDraft): Promise<void> {
    if (calendarBusy) return;
    const calendarId = barber.calendarId.trim();
    if (!calendarId) return;
    const nextName = window.prompt('Nuevo nombre para el calendario:', barber.name.trim() || 'Calendario Seresta');
    if (nextName === null) return;
    const summary = nextName.trim();
    if (!summary) {
      notify.warning('Nombre vacío', 'El nombre del calendario no puede quedar vacío.');
      return;
    }
    setCalendarBusy(`rename:${barber.uid}`);
    try {
      await api.renameGoogleCalendar({ calendarId, summary });
      notify.success('Calendario renombrado', 'El nombre se actualizó en Google Calendar.');
    } catch (error) {
      notify.error('No se pudo renombrar el calendario', errorMessage(error));
    } finally {
      setCalendarBusy(null);
    }
  }

  async function handleUnlinkCalendar(barber: BarberDraft): Promise<void> {
    if (calendarBusy) return;
    if (dirty) {
      notify.warning('Guarda los cambios primero', 'Guarda o descarta los cambios pendientes antes de desvincular.');
      return;
    }
    const confirmed = await confirmAction({
      title: `¿Desvincular calendario de ${barber.name || 'este barbero'}?`,
      text: 'Se quitará el vínculo local en Seresta, pero el calendario y sus eventos en Google NO se borrarán. Podrás volver a vincularlo después.',
      confirmText: 'Sí, desvincular',
      cancelText: 'Cancelar',
      tone: 'warning',
    });
    if (!confirmed) return;
    setCalendarBusy(`unlink:${barber.uid}`);
    try {
      const baseDraft = configToFormDraft(props.config);
      const nextBarbers = baseDraft.barbers.map((b) =>
        b.uid === barber.uid ? { ...b, calendarId: '', hasCustomHours: b.hasCustomHours } : b,
      );
      // also clear calendarUrl in raw payload via formDraftToConfig merge
      const merged = formDraftToConfig({ ...baseDraft, barbers: nextBarbers }, props.config) as any;
      if (Array.isArray(merged.barberos)) {
        merged.barberos = merged.barberos.map((b: any) => {
          const matches = (barber.originalId && b.id === barber.originalId) || (!barber.originalId && b.id === barberIdFor(barber, 0));
          if (!matches) return b;
          const copy = { ...b };
          delete copy.calendarId;
          delete copy.calendarUrl;
          return copy;
        });
      }
      await props.onSaveConfig(merged);
      await props.onReloadConfig();
      notify.success('Calendario desvinculado', 'El calendario sigue existiendo en Google; solo se quitó el vínculo local.');
    } catch (error) {
      notify.error('No se pudo desvincular el calendario', errorMessage(error));
    } finally {
      setCalendarBusy(null);
    }
  }

  async function handleDeleteCalendar(barber: BarberDraft): Promise<void> {
    if (calendarBusy) return;
    const calendarId = barber.calendarId.trim();
    if (!calendarId) return;
    const confirmed = await confirmAction({
      title: `¿Eliminar calendario de Google para ${barber.name || 'este barbero'}?`,
      text: `Esto eliminará el calendario "${calendarId}" en Google Calendar. Los eventos de ese calendario se perderán en Google. Esta acción NO se puede deshacer. Si solo quieres dejar de usarlo en Seresta, usa "Desvincular".`,
      confirmText: 'Sí, eliminar calendario de Google',
      cancelText: 'Cancelar',
      tone: 'danger',
    });
    if (!confirmed) return;
    const typed = window.prompt(`Para confirmar, escribe el ID del calendario:\n${calendarId}`);
    if (typed !== calendarId) {
      if (typed !== null) notify.warning('Confirmación incorrecta', 'El ID no coincide. No se eliminó el calendario.');
      return;
    }
    setCalendarBusy(`delete:${barber.uid}`);
    try {
      await api.deleteGoogleCalendar({ calendarId, confirmCalendarId: calendarId });
      // desvincular localmente
      const baseDraft = configToFormDraft(props.config);
      const nextBarbers = baseDraft.barbers.map((b) =>
        b.uid === barber.uid ? { ...b, calendarId: '' } : b,
      );
      const merged = formDraftToConfig({ ...baseDraft, barbers: nextBarbers }, props.config) as any;
      if (Array.isArray(merged.barberos)) {
        merged.barberos = merged.barberos.map((b: any) => {
          const matches = (barber.originalId && b.id === barber.originalId) || b.calendarId === calendarId;
          if (!matches) return b;
          const copy = { ...b };
          delete copy.calendarId;
          delete copy.calendarUrl;
          return copy;
        });
      }
      await props.onSaveConfig(merged);
      await props.onReloadConfig();
      notify.success('Calendario eliminado', 'El calendario se eliminó en Google y se desvinculó de Seresta.');
    } catch (error) {
      notify.error('No se pudo eliminar el calendario', errorMessage(error));
    } finally {
      setCalendarBusy(null);
    }
  }

  async function handleEnsureCalendars(): Promise<void> {
    if (busy) return;
    if (dirty) {
      notify.warning(
        'Primero guarda tus cambios',
        'Pulsa «Guardar barberos» antes de crear los calendarios faltantes en Google.',
      );
      return;
    }
    setBusy('ensure');
    try {
      notify.info('Creando calendarios faltantes…', 'Conectando con la cuenta de Google autorizada.');
      const result = await api.ensureBarberCalendars();
      await props.onReloadConfig();
      if (result.ok) {
        if (result.createdCount > 0) {
          props.onCelebrate(
            `¡${result.createdCount} calendario(s) listo(s)!`,
            'Cada barbero ya tiene su agenda creada en Google Calendar.',
          );
          notify.success(
            `Listo: ${result.createdCount} calendario(s) creado(s)`,
            'Cada barbero ya tiene su propio calendario vinculado.',
          );
        } else {
          notify.info('No faltan calendarios', 'Todos los barberos activos ya tienen calendario.');
        }
      } else {
        const detail = result.errors.map((e) => `${e.barberId}: ${e.message}`).join(' · ');
        notify.error(result.error ?? 'No se pudieron crear todos los calendarios', detail || undefined);
      }
    } catch (error) {
      notify.error('Falló la creación de calendarios', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  const allExpanded = barbers.length > 0 && barbers.every((b) => expandedUids.has(b.uid));

  return (
    <div class="view-container">
      <header class="view-header">
        <div>
          <h1 class="view-title">Barberos y calendarios</h1>
          <p class="view-subtitle">
            Haz clic en cualquier barbero para expandir o minimizar su ficha y editar sus datos con comodidad.
          </p>
        </div>

        <div class="btn-row" data-tour="barbers-actions">
          <button
            type="button"
            class="btn"
            disabled={busy !== null}
            onClick={() => void handleEnsureCalendars()}
          >
            <IconCalendarPlus size={17} aria-hidden="true" />
            {busy === 'ensure' ? 'Creando…' : 'Crear calendarios faltantes'}
          </button>

          <button
            type="button"
            class="btn btn-primary"
            disabled={busy !== null}
            onClick={appendAndFocusBarber}
          >
            <IconUserPlus size={17} aria-hidden="true" />
            Agregar barbero
          </button>
        </div>
      </header>

      <SerestaCompanion section="barbers" onStartTour={props.onStartTour} />

      {barbers.length > 1 && (
        <div class="list-toolbar">
          <span class="field-hint">
            Mostrando {barbers.length} barberos ({expandedUids.size} expandido{expandedUids.size === 1 ? '' : 's'}).
          </span>
          <div class="btn-row">
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              disabled={allExpanded}
              onClick={expandAll}
            >
              <IconChevronsDown size={15} aria-hidden="true" />
              Expandir todos
            </button>
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              disabled={expandedUids.size === 0}
              onClick={collapseAll}
            >
              <IconChevronsUp size={15} aria-hidden="true" />
              Minimizar todos
            </button>
          </div>
        </div>
      )}

      {barbers.length === 0 ? (
        <section class="surface-card empty-state">
          <p>Todavía no hay barberos configurados.</p>
          <p class="field-hint">
            Agrega a cada persona del equipo para que tus clientes puedan elegir con quién reservar y sus citas no se crucen.
          </p>
          <button
            type="button"
            class="btn btn-primary"
            onClick={appendAndFocusBarber}
          >
            <IconPlus size={17} aria-hidden="true" />
            Agregar primer barbero
          </button>
        </section>
      ) : (
        <div class="editor-stack" data-tour="barbers-list" ref={listContainerRef}>
          {barbers.map((barber, index) => {
            const isExpanded = expandedUids.has(barber.uid);
            const isHoursDrawerOpen = openHoursUids.has(barber.uid);
            const isHighlighted = highlightedUid === barber.uid;
            const link = calendarLink({ calendarId: barber.calendarId });
            const displayName = barber.name.trim() || `Nuevo barbero #${index + 1}`;
            const servicesSummary =
              barber.serviceIds.length === 0
                ? 'Todos los servicios'
                : `${barber.serviceIds.length} servicio(s)`;
            const hoursSummary = barber.hasCustomHours
              ? `Horario propio (${countOpenDays(barber)} días)`
              : 'Horario general';

            return (
              <article
                key={barber.uid}
                data-barber-uid={barber.uid}
                class={[
                  'barber-editor-card',
                  isExpanded ? '' : 'is-collapsed',
                  barber.active ? '' : 'is-inactive',
                  isHighlighted ? 'is-newly-added' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <div class="editor-card-head">
                  <button
                    type="button"
                    class="barber-collapse-trigger"
                    aria-expanded={isExpanded}
                    title={isExpanded ? 'Minimizar tarjeta' : 'Expandir tarjeta para editar'}
                    onClick={() => toggleExpanded(barber.uid)}
                  >
                    <span class="barber-collapse-chevron" aria-hidden="true">
                      {isExpanded ? <IconChevronDown size={18} /> : <IconChevronRight size={18} />}
                    </span>
                    <div class="barber-head-info">
                      <div class="editor-card-title">
                        <span>{displayName}</span>
                        <span class={`status-pill ${barber.active ? 'tone-success' : 'tone-neutral'}`}>
                          {barber.active ? 'Activo' : 'Inactivo'}
                        </span>
                        <span class={`status-pill ${barber.calendarId.trim() ? 'tone-info' : 'tone-warning'}`}>
                          {barber.calendarId.trim() ? 'Calendario vinculado' : 'Calendario pendiente'}
                        </span>
                      </div>
                      {!isExpanded && (
                        <div class="barber-collapsed-summary">
                          <span>{servicesSummary}</span>
                          <span>·</span>
                          <span>{hoursSummary}</span>
                          {barber.email.trim() && (
                            <>
                              <span>·</span>
                              <span>{barber.email.trim()}</span>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </button>

                  <div class="btn-row">
                    <label class="switch-row">
                      <input
                        type="checkbox"
                        checked={barber.active}
                        onChange={(e) => updateBarber(barber.uid, { active: e.currentTarget.checked })}
                      />
                      <span>Recibe citas</span>
                    </label>

                    <button
                      type="button"
                      class="btn btn-sm"
                      onClick={() => openExternalCalendar(link, barber.name || 'este barbero')}
                    >
                      <IconCalendar size={15} aria-hidden="true" />
                      Calendario
                    </button>

                    <button
                      type="button"
                      class="btn btn-sm btn-ghost"
                      onClick={() => toggleExpanded(barber.uid)}
                    >
                      {isExpanded ? (
                        <>
                          <IconChevronUp size={15} aria-hidden="true" />
                          Minimizar
                        </>
                      ) : (
                        <>
                          <IconChevronDown size={15} aria-hidden="true" />
                          Editar
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      class="btn btn-sm btn-danger-ghost btn-icon"
                      title="Quitar barbero del borrador"
                      aria-label={`Quitar a ${displayName}`}
                      onClick={() => void handleRemoveBarber(barber)}
                    >
                      <IconTrash size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <>
                    <div class="form-grid-2">
                      <label class="field">
                        <span class="field-label">Nombre visible para clientes *</span>
                        <input
                          type="text"
                          class="input"
                          data-focus-role="barber-name"
                          placeholder="Ej: Carlos"
                          value={barber.name}
                          onInput={(e) => updateBarber(barber.uid, { name: e.currentTarget.value })}
                        />
                      </label>

                      <label class="field">
                        <span class="field-label">Correo de Google para compartirle su agenda</span>
                        <input
                          type="email"
                          class="input"
                          placeholder="Ej: carlos@gmail.com (opcional)"
                          value={barber.email}
                          onInput={(e) => updateBarber(barber.uid, { email: e.currentTarget.value })}
                        />
                      </label>
                    </div>

                    {/* Selector visual de servicios permitidos */}
                    <div class="field">
                      <span class="field-label">Servicios que realiza</span>
                      <span class="field-hint">
                        {barber.serviceIds.length === 0
                          ? 'Ahora mismo atiende TODOS los servicios activos del negocio. Marca servicios específicos solo si quieres limitarlo.'
                          : `Limitado a ${barber.serviceIds.length} servicio(s) seleccionado(s). Desmarca todos para que atienda cualquiera.`}
                      </span>
                      {catalogServices.length > 0 && (
                        <div class="chip-selector">
                          {catalogServices.map((srv) => {
                            const selected = barber.serviceIds.includes(srv.id);
                            return (
                              <label
                                key={srv.id}
                                class={`chip-option ${selected ? 'is-selected' : ''}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={selected}
                                  onChange={(e) =>
                                    toggleBarberService(barber, srv.id, e.currentTarget.checked)
                                  }
                                />
                                <span>
                                  {srv.name}
                                  {!srv.active ? ' (inactivo)' : ''}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Horario personalizado opcional con sub-panel colapsable para no alargar la tarjeta */}
                    <div class="custom-hours-box">
                      <div class="custom-hours-box-head">
                        <label class="switch-row">
                          <input
                            type="checkbox"
                            checked={barber.hasCustomHours}
                            onChange={(e) => {
                              const checked = e.currentTarget.checked;
                              updateBarber(barber.uid, { hasCustomHours: checked });
                              toggleHoursScheduleOpen(barber.uid, checked);
                            }}
                          />
                          <span>Tiene horario propio (distinto al horario general del negocio)</span>
                        </label>

                        {barber.hasCustomHours && (
                          <button
                            type="button"
                            class="btn btn-sm btn-ghost"
                            onClick={() => toggleHoursScheduleOpen(barber.uid)}
                          >
                            {isHoursDrawerOpen ? (
                              <>
                                <IconChevronUp size={15} aria-hidden="true" />
                                Ocultar días ({countOpenDays(barber)} abiertos)
                              </>
                            ) : (
                              <>
                                <IconChevronDown size={15} aria-hidden="true" />
                                Editar días ({countOpenDays(barber)} abiertos)
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      {!barber.hasCustomHours && (
                        <span class="field-hint">
                          Usa automáticamente el horario general del negocio.
                        </span>
                      )}

                      {barber.hasCustomHours && isHoursDrawerOpen && (
                        <HoursEditor
                          value={barber.customHours}
                          onChange={(nextHours) =>
                            updateBarber(barber.uid, { customHours: nextHours })
                          }
                        />
                      )}
                    </div>

                    {/* Opciones técnicas ocultas por defecto */}
                    <div class="custom-hours-box">
                      <div class="custom-hours-box-head">
                        <span class="field-label">Gestión de calendario</span>
                        <div class="btn-row">
                          <button
                            type="button"
                            class="btn btn-sm"
                            disabled={calendarBusy !== null || dirty}
                            onClick={() => void handleLoadCalendars(barber.uid)}
                          >
                            {calendarBusy === `list:${barber.uid}` ? 'Cargando…' : 'Vincular existente'}
                          </button>
                          {barber.calendarId.trim() && (
                            <button type="button" class="btn btn-sm" disabled={calendarBusy !== null || dirty} onClick={() => void handleUnlinkCalendar(barber)}>
                              {calendarBusy === `unlink:${barber.uid}` ? 'Desvinculando…' : 'Desvincular'}
                            </button>
                          )}
                        </div>
                      </div>
                      <span class="field-hint">
                        {barber.calendarId.trim()
                          ? `Calendario vinculado: ${barber.calendarId.trim()}`
                          : 'Sin calendario vinculado. Puedes crear uno con “Crear calendarios faltantes” o vincular uno existente.'}
                        {dirty ? ' Guarda los cambios pendientes antes de vincular/desvincular.' : ''}
                      </span>
                      <span class="field-hint">
                        Para renombrar o eliminar un calendario, hazlo directamente desde Google Calendar. Aquí puedes desvincularlo sin borrar nada en Google.
                      </span>

                      {calendarListForUid === barber.uid && calendarList && (
                        <div class="editor-stack" style={{ marginTop: '10px' }}>
                          <span class="field-label">Selecciona un calendario de la cuenta conectada</span>
                          {calendarList.length === 0 ? (
                            <p class="field-hint">No hay calendarios disponibles.</p>
                          ) : (
                            calendarList.map((cal) => (
                              <div key={cal.id} class="barber-collapsed-summary" style={{ justifyContent: 'space-between', gap: '8px' }}>
                                <span>
                                  <strong>{cal.summary}</strong> {cal.primary ? '(principal)' : ''} — <span class="field-hint">{cal.id}</span>
                                </span>
                                <button
                                  type="button"
                                  class="btn btn-sm btn-primary"
                                  disabled={calendarBusy !== null || dirty}
                                  onClick={() => void handleLinkCalendar(barber, index, cal.id)}
                                >
                                  {calendarBusy === `link:${barber.uid}` ? 'Vinculando…' : 'Vincular'}
                                </button>
                              </div>
                            ))
                          )}
                          <div>
                            <button type="button" class="btn btn-sm btn-ghost" onClick={() => { setCalendarListForUid(null); setCalendarList(null); }}>Cerrar lista</button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Opciones avanzadas */}
                    <details class="advanced-details">
                      <summary>Opciones avanzadas (ID interno y Calendar ID manual)</summary>
                      <div class="advanced-details-body form-grid-2">
                        <label class="field">
                          <span class="field-label">Identificador interno</span>
                          <input
                            type="text"
                            class="input"
                            placeholder="Automático según el nombre"
                            value={barber.id}
                            onInput={(e) => updateBarber(barber.uid, { id: e.currentTarget.value })}
                          />
                        </label>
                        <label class="field">
                          <span class="field-label">ID de Google Calendar</span>
                          <input
                            type="text"
                            class="input"
                            placeholder="Déjalo vacío para que Seresta lo cree automáticamente"
                            value={barber.calendarId}
                            onInput={(e) =>
                              updateBarber(barber.uid, { calendarId: e.currentTarget.value })
                            }
                          />
                        </label>
                      </div>
                    </details>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {(dirty || barbers.length > 0) && (
        <div class="sticky-save-bar">
          <span class={dirty ? 'text-warn' : 'text-muted'}>
            {dirty
              ? 'Tienes cambios en barberos sin guardar.'
              : 'Todos los cambios de barberos están guardados.'}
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
              class="btn btn-primary"
              disabled={busy !== null || !dirty}
              onClick={() => void handleSave()}
            >
              <IconDeviceFloppy size={17} aria-hidden="true" />
              {busy === 'save' ? 'Guardando…' : 'Guardar barberos'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
