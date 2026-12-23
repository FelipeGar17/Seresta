import {
  IconAlertTriangle,
  IconCalendar,
  IconCalendarPlus,
  IconChevronDown,
  IconChevronRight,
  IconChevronsDown,
  IconChevronsUp,
  IconChevronUp,
  IconDeviceFloppy,
  IconPlus,
  IconRefresh,
  IconTrash,
  IconUserPlus,
} from '@tabler/icons-preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { api, errorMessage } from '../api.js';
import type { CalendarCheckItem, RuntimeUiState } from '../api.js';
import { HoursEditor } from '../components/HoursEditor.js';
import { SerestaCompanion } from '../components/SerestaCompanion.js';
import {
  calendarLink,
  configToFormDraft,
  createEmptyBarberDraft,
  formDraftToConfig,
  readBusinessType,
  readCustomStaffLabel,
  slugify,
  WEEKDAYS,
  withBarberCalendarUnlinked,
} from '../config-model.js';
import type { BarberDraft, JsonObject } from '../config-model.js';
import { confirmAction, notify, openExternalCalendar } from '../notify.js';
import type { GoogleCalendarListItemDto } from '../api.js';
import { staffPluralLabel, staffSingularLabel } from '../business-profile-ui.js';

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

  const initialBarbers = useMemo(() => configToFormDraft(props.config).barbers, []);
  const [barbers, setBarbers] = useState<BarberDraft[]>(() => initialBarbers);
  const [expandedUids, setExpandedUids] = useState<Set<string>>(() =>
    defaultExpandedSet(initialBarbers),
  );
  const [openHoursUids, setOpenHoursUids] = useState<Set<string>>(() => new Set());
  const [highlightedUid, setHighlightedUid] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<'save' | 'ensure' | null>(null);
  const [calendarBusy, setCalendarBusy] = useState<string | null>(null);
  const [calendarList, setCalendarList] = useState<GoogleCalendarListItemDto[] | null>(null);
  const [calendarListForUid, setCalendarListForUid] = useState<string | null>(null);
  const [calendarChecks, setCalendarChecks] = useState<CalendarCheckItem[]>([]);
  const [calendarCheckNotice, setCalendarCheckNotice] = useState<string | null>(null);
  const [calendarCheckBusy, setCalendarCheckBusy] = useState(false);

  const barbersRef = useRef<BarberDraft[]>(barbers);
  barbersRef.current = barbers;
  const calendarChecksRef = useRef<CalendarCheckItem[]>(calendarChecks);
  calendarChecksRef.current = calendarChecks;
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const pendingFocusUidRef = useRef<string | null>(null);
  const calendarCheckInFlightRef = useRef(false);
  const lastCalendarCheckAtRef = useRef(0);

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
      barbersRef.current = next;
      setBarbers(next);
      const nextExpanded = defaultExpandedSet(next);
      const brokenIds = new Set(
        calendarChecksRef.current.filter((item) => item.state !== 'ok').map((item) => item.barberId),
      );
      for (const draft of next) {
        if (draft.originalId && brokenIds.has(draft.originalId)) {
          nextExpanded.add(draft.uid);
        }
      }
      setExpandedUids(nextExpanded);
    }
  }, [props.config, dirty]);

  useEffect(() => {
    if (props.autoAddBarber) {
      appendAndFocusBarber();
      props.onConsumeAutoAdd();
    }
  }, [props.autoAddBarber]);

  // Comprueba en Google que los calendarios vinculados siguen existiendo.
  useEffect(() => {
    if (dirty) return;
    void refreshCalendarChecks();
  }, [props.config, dirty]);

  // Al regresar del navegador (p. ej. tras eliminar o crear un calendario en Google),
  // revalidar automáticamente sin obligar a cambiar de sección.
  useEffect(() => {
    const onFocusOrVisible = (): void => {
      if (document.visibilityState === 'hidden' || dirty) return;
      if (Date.now() - lastCalendarCheckAtRef.current < 2500) return;
      void refreshCalendarChecks();
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [dirty, props.config]);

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
      `Nueva tarjeta de ${staffSingularLower} creada`,
      `Escribe su nombre en la tarjeta resaltada y luego pulsa «Guardar ${staffPluralLower}».`,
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
      barber.name.trim()
        ? `Se quitó a ${barber.name.trim()} del borrador`
        : 'Se quitó una tarjeta del borrador',
      `Recuerda pulsar «Guardar ${staffPluralLower}» para confirmar el cambio.`,
    );
  }

  function handleDiscard(): void {
    const reset = configToFormDraft(props.config).barbers;
    setBarbers(reset);
    setExpandedUids(defaultExpandedSet(reset));
    markDirty(false);
    notify.info('Cambios descartados', 'Se restauró la lista del equipo guardada.');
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
        'Los datos de tu equipo quedaron guardados en Seresta.',
      );
      if (props.runtimeState === 'ready') {
        notify.success(
          'Equipo guardado correctamente',
          'Si agregaste personas o cambiaste horarios, reinicia Seresta en Inicio para aplicar el nuevo catálogo.',
        );
      } else {
        notify.success('Equipo guardado correctamente', 'Los cambios ya quedaron registrados en tu negocio.');
      }
    } catch (error) {
      notify.error('No se pudieron guardar los cambios del equipo', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  function barberIdFor(barber: BarberDraft, index: number): string {
    return barber.originalId || barber.id.trim() || slugify(barber.name, `barbero-${index + 1}`);
  }

  async function refreshCalendarChecks(): Promise<void> {
    if (calendarCheckInFlightRef.current) return;
    calendarCheckInFlightRef.current = true;
    lastCalendarCheckAtRef.current = Date.now();
    setCalendarCheckBusy(true);
    try {
      const auth = await api.getGoogleAuthStatus();
      if (!auth.connected) {
        setCalendarChecks([]);
        setCalendarCheckNotice(
          'Conecta Google Calendar para comprobar si los calendarios del equipo siguen disponibles.',
        );
        return;
      }
      const result = await api.verifyBarberCalendars();
      setCalendarChecks(result.items);
      const brokenBarberIds = new Set(
        result.items.filter((item) => item.state !== 'ok').map((item) => item.barberId),
      );
      if (brokenBarberIds.size > 0) {
        setExpandedUids((prev) => {
          const next = new Set(prev);
          for (const draft of barbersRef.current) {
            if (draft.originalId && brokenBarberIds.has(draft.originalId)) {
              next.add(draft.uid);
            }
          }
          return next;
        });
        setCalendarCheckNotice(
          `Atención: ${brokenBarberIds.size} miembro(s) del equipo requieren revisar su calendario antes de atender citas.`,
        );
      } else {
        setCalendarCheckNotice('Todos los calendarios del equipo activo están verificados en Google.');
      }
    } catch (error) {
      setCalendarChecks([]);
      setCalendarCheckNotice(`No se pudieron comprobar los calendarios: ${errorMessage(error)}`);
    } finally {
      calendarCheckInFlightRef.current = false;
      setCalendarCheckBusy(false);
    }
  }

  function calendarCheckFor(barber: BarberDraft): CalendarCheckItem | undefined {
    if (!barber.originalId) return undefined;
    return calendarChecks.find((item) => item.barberId === barber.originalId);
  }

  async function handleCreateCalendar(barber: BarberDraft): Promise<void> {
    if (calendarBusy) return;
    const barberId = barber.originalId;
    if (!barberId) {
      notify.warning(
        `Guarda la tarjeta de ${staffSingularLower} primero`,
        `Pulsa «Guardar ${staffPluralLower}» para que Seresta pueda crear su calendario.`,
      );
      return;
    }
    if (dirty) {
      notify.warning(
        'Guarda los cambios primero',
        'Antes de crear un calendario, guarda los cambios pendientes del equipo.',
      );
      return;
    }
    const confirmed = await confirmAction({
      title: `¿Crear un calendario nuevo para ${barber.name.trim() || 'esta persona'}?`,
      text: 'Se creará un calendario nuevo en la cuenta de Google conectada y quedará vinculado a esta persona. Los eventos del calendario anterior no se recuperan.',
      confirmText: 'Sí, crear calendario',
      cancelText: 'Cancelar',
      tone: 'warning',
    });
    if (!confirmed) return;

    setCalendarBusy(`create:${barber.uid}`);
    try {
      const result = await api.createBarberCalendar({ barberId });
      await props.onReloadConfig();
      setCalendarChecks((prev) => prev.filter((item) => item.barberId !== barberId));
      notify.success(
        'Calendario creado',
        `${
          result.shared
            ? 'Se creó y se compartió con el correo de la persona.'
            : 'Quedó vinculado a esta persona. Si usa otro correo, compártelo desde Google Calendar.'
        }${
          props.runtimeState === 'ready'
            ? ' Reinicia Seresta en Inicio para que empiece a usarlo.'
            : ''
        }`,
      );
      props.onCelebrate(
        '¡Calendario listo!',
        `La agenda de ${barber.name.trim() || 'tu equipo'} ya está en Google Calendar.`,
      );
      void refreshCalendarChecks();
    } catch (error) {
      notify.error('No se pudo crear el calendario', errorMessage(error));
    } finally {
      setCalendarBusy(null);
    }
  }

  async function handleLoadCalendars(uid: string): Promise<void> {
    if (calendarBusy) return;
    setExpandedUids((prev) => {
      const next = new Set(prev);
      next.add(uid);
      return next;
    });
    setCalendarBusy(`list:${uid}`);
    // La lista se recarga siempre: nunca reutilizar una lista anterior que
    // podría incluir un calendario ya eliminado.
    setCalendarList(null);
    setCalendarListForUid(uid);
    try {
      const items = await api.listGoogleCalendars();
      setCalendarList(items);
      if (items.length === 0) {
        notify.info('No se encontraron calendarios', 'La cuenta no devolvió calendarios disponibles para vincular.');
      }
    } catch (error) {
      setCalendarList(null);
      setCalendarListForUid(null);
      notify.error('No se pudieron cargar los calendarios', errorMessage(error));
    } finally {
      setCalendarBusy(null);
    }
  }

  async function handleLinkCalendar(barber: BarberDraft, index: number, calendarId: string): Promise<void> {
    if (calendarBusy) return;
    if (dirty) {
      notify.warning('Guarda los cambios primero', 'Antes de vincular un calendario, guarda los cambios pendientes del equipo.');
      return;
    }
    const id = barberIdFor(barber, index);
    setCalendarBusy(`link:${barber.uid}`);
    try {
      await api.linkBarberCalendar({ barberId: id, calendarId });
      await props.onReloadConfig();
      setCalendarChecks((prev) => prev.filter((item) => item.barberId !== id));
      notify.success('Calendario vinculado', `Se vinculó el calendario a ${barber.name || id}.`);
      setCalendarListForUid(null);
      void refreshCalendarChecks();
    } catch (error) {
      notify.error('No se pudo vincular el calendario', errorMessage(error));
    } finally {
      setCalendarBusy(null);
    }
  }

  async function handleUnlinkCalendar(barber: BarberDraft, index: number): Promise<void> {
    if (calendarBusy) return;
    if (dirty || !props.config) {
      notify.warning('Guarda los cambios primero', 'Guarda o descarta los cambios pendientes antes de desvincular.');
      return;
    }
    const confirmed = await confirmAction({
      title: `¿Desvincular calendario de ${barber.name || 'esta persona'}?`,
      text: 'Se quitará el vínculo local en Seresta, pero el calendario y sus eventos en Google NO se borrarán. Mientras esta persona esté activa y sin calendario, Seresta no podrá iniciar hasta que crees o vincules uno.',
      confirmText: 'Sí, desvincular',
      cancelText: 'Cancelar',
      tone: 'warning',
    });
    if (!confirmed) return;
    const id = barberIdFor(barber, index);
    setCalendarBusy(`unlink:${barber.uid}`);
    try {
      const updated = withBarberCalendarUnlinked(props.config, id);
      await props.onSaveConfig(updated);
      await props.onReloadConfig();
      setCalendarListForUid(null);
      setCalendarList(null);
      setCalendarChecks((prev) => prev.filter((item) => item.barberId !== id));
      void refreshCalendarChecks();
      if (props.runtimeState === 'ready') {
        notify.warning(
          'Calendario desvinculado',
          'Esta persona quedó sin agenda. Crea o vincula un calendario y reinicia Seresta en Inicio.',
        );
      } else {
        notify.success(
          'Calendario desvinculado',
          'Se quitó el vínculo local. Crea uno nuevo o vincula otro existente antes de iniciar Seresta.',
        );
      }
    } catch (error) {
      notify.error('No se pudo desvincular el calendario', errorMessage(error));
    } finally {
      setCalendarBusy(null);
    }
  }

  async function handleEnsureCalendars(): Promise<void> {
    if (busy) return;
    if (dirty) {
      notify.warning(
        'Primero guarda tus cambios',
        `Pulsa «Guardar ${staffPluralLower}» antes de crear los calendarios faltantes en Google.`,
      );
      return;
    }
    setBusy('ensure');
    try {
      notify.info('Creando calendarios faltantes…', 'Conectando con la cuenta de Google autorizada.');
      const result = await api.ensureBarberCalendars();
      await props.onReloadConfig();
      void refreshCalendarChecks();
      if (result.ok) {
        if (result.createdCount > 0) {
          props.onCelebrate(
            `¡${result.createdCount} calendario(s) listo(s)!`,
            'Cada persona del equipo activo ya tiene su agenda creada en Google Calendar.',
          );
          notify.success(
            `Listo: ${result.createdCount} calendario(s) creado(s)`,
            'Cada persona del equipo activo ya tiene su propio calendario vinculado.',
          );
        } else {
          notify.info('No faltan calendarios', 'Todo el equipo activo ya tiene calendario.');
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
          <h1 class="view-title">{staffPlural} y calendarios</h1>
          <p class="view-subtitle">
            Haz clic en cualquier tarjeta para expandir o minimizar la ficha y editar sus datos con comodidad.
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
            {`Agregar ${staffSingularLower}`}
          </button>
        </div>
      </header>

      <SerestaCompanion section="barbers" onStartTour={props.onStartTour} />

      <div class="calendar-check-bar">
        <span class="field-hint" role="status">
          {calendarCheckBusy
            ? 'Comprobando calendarios en Google…'
            : (calendarCheckNotice ?? 'Comprueba que los calendarios del equipo sigan disponibles en Google.')}
        </span>
        {!calendarCheckBusy && (
          <button
            type="button"
            class="btn btn-sm btn-ghost"
            onClick={() => void refreshCalendarChecks()}
          >
            <IconRefresh size={15} aria-hidden="true" />
            Comprobar calendarios
          </button>
        )}
      </div>

      {barbers.length > 1 && (
        <div class="list-toolbar">
          <span class="field-hint">
            Mostrando {barbers.length} {staffPluralLower} ({expandedUids.size} expandido{expandedUids.size === 1 ? '' : 's'}).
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
          <p>Todavía no hay {staffPluralLower} en el equipo.</p>
          <p class="field-hint">
            Agrega a cada persona del equipo para que tus clientes puedan elegir con quién reservar y sus citas no se crucen.
          </p>
          <button
            type="button"
            class="btn btn-primary"
            onClick={appendAndFocusBarber}
          >
            <IconPlus size={17} aria-hidden="true" />
            {`Agregar ${staffSingularLower}`}
          </button>
        </section>
      ) : (
        <div class="editor-stack" data-tour="barbers-list" ref={listContainerRef}>
          {barbers.map((barber, index) => {
            const isExpanded = expandedUids.has(barber.uid);
            const isHoursDrawerOpen = openHoursUids.has(barber.uid);
            const isHighlighted = highlightedUid === barber.uid;
            const link = calendarLink({ calendarId: barber.calendarId });
            const calendarCheck = calendarCheckFor(barber);
            const displayName = barber.name.trim() || `Nueva ficha #${index + 1}`;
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
                        {(() => {
                          const state = calendarCheck?.state;
                          const tone =
                            state === 'ok'
                              ? 'tone-success'
                              : state === 'missing' || state === 'forbidden' || state === 'error'
                                ? 'tone-danger'
                                : 'tone-warning';
                          const label =
                            state === 'ok'
                              ? 'Calendario verificado'
                              : state === 'missing'
                                ? 'Calendario no encontrado'
                                : state === 'forbidden'
                                  ? 'Sin acceso al calendario'
                                  : state === 'error'
                                    ? 'Revisar calendario'
                                    : state === 'unlinked' || !barber.calendarId.trim()
                                      ? 'Calendario pendiente'
                                      : 'Calendario sin verificar';
                          return <span class={`status-pill ${tone}`}>{label}</span>;
                        })()}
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
                      onClick={() => openExternalCalendar(link, barber.name || 'esta persona')}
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
                      title="Quitar tarjeta del borrador"
                      aria-label={`Quitar a ${displayName}`}
                      onClick={() => void handleRemoveBarber(barber)}
                    >
                      <IconTrash size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {calendarCheck && calendarCheck.state !== 'ok' && (
                  <div class="inline-callout" role="status">
                    <div class="inline-callout-head">
                      <IconAlertTriangle size={18} aria-hidden="true" />
                      <strong>
                        {calendarCheck.state === 'unlinked'
                          ? 'Esta persona no tiene calendario'
                          : calendarCheck.state === 'forbidden'
                            ? 'Este calendario ya no es accesible'
                            : calendarCheck.state === 'missing'
                              ? 'Google ya no encuentra este calendario'
                              : 'No se pudo comprobar este calendario'}
                      </strong>
                    </div>
                    <p class="field-hint">
                      {calendarCheck.message ??
                        'Puede haber sido eliminado o haber perdido permisos. Elige cómo continuar:'}
                    </p>
                    <div class="btn-row">
                      <button
                        type="button"
                        class="btn btn-sm btn-primary"
                        disabled={calendarBusy !== null || dirty}
                        onClick={() => void handleCreateCalendar(barber)}
                      >
                        <IconCalendarPlus size={15} aria-hidden="true" />
                        {calendarBusy === `create:${barber.uid}` ? 'Creando…' : 'Crear uno nuevo'}
                      </button>
                      <button
                        type="button"
                        class="btn btn-sm"
                        disabled={calendarBusy !== null || dirty}
                        onClick={() => void handleLoadCalendars(barber.uid)}
                      >
                        {calendarBusy === `list:${barber.uid}` ? 'Cargando…' : 'Vincular existente'}
                      </button>
                    </div>
                    <span class="field-hint">
                      Los eventos del calendario eliminado no se recuperan. Las citas confirmadas siguen guardadas en Seresta.
                    </span>
                  </div>
                )}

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
                            <button type="button" class="btn btn-sm" disabled={calendarBusy !== null || dirty} onClick={() => void handleUnlinkCalendar(barber, index)}>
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
                        <div class="editor-stack calendar-picker-box">
                          <span class="field-label">Selecciona un calendario disponible de la cuenta conectada</span>
                          {calendarList.length === 0 ? (
                            <p class="field-hint">No hay calendarios editables disponibles en esta cuenta.</p>
                          ) : (
                            calendarList.map((cal) => (
                              <div key={cal.id} class="calendar-picker-row">
                                <span class="calendar-picker-label">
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
              ? 'Tienes cambios en el equipo sin guardar.'
              : 'Todos los cambios del equipo están guardados.'}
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
              {busy === 'save' ? 'Guardando…' : `Guardar ${staffPluralLower}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
