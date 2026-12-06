type RuntimeUiState = 'stopped' | 'starting' | 'awaiting-whatsapp-link' | 'ready' | 'disconnected' | 'error';
type ComponentState = 'idle' | 'starting' | 'ok' | 'warning' | 'error' | 'action-required';

interface ComponentStatus {
  state: ComponentState;
  label: string;
  detail: string;
  action?: 'retry' | 'reauthorize-calendar';
  actionLabel?: string;
}

interface DesktopStatusSnapshot {
  state: RuntimeUiState;
  detail: string;
  whatsappQrDataUrl?: string;
  components: {
    whatsapp: ComponentStatus;
    calendar: ComponentStatus;
    inbox: ComponentStatus;
  };
  businessName?: string;
  calendarId?: string;
}

interface DiagnosticEvent {
  time: string;
  level: 'info' | 'warning' | 'error';
  message: string;
}

interface ConfigStatus {
  path: string;
  exists: boolean;
  valid: boolean;
  businessName?: string;
  error?: string;
}

interface ConfigLoadResult {
  exists: boolean;
  config?: any;
  error?: string;
}

interface ConfigValidationResult {
  valid: boolean;
  error?: string;
  field?: string;
}

interface EnsureBarberCalendarsResult {
  ok: boolean;
  updated: boolean;
  createdCount: number;
  errors: Array<{ barberId: string; message: string }>;
  error?: string;
}

interface SerestaApi {
  startRuntime(): Promise<void>;
  stopRuntime(): Promise<void>;
  retryRuntime(): Promise<void>;
  requestCalendarReauth(): Promise<void>;
  getStatus(): Promise<DesktopStatusSnapshot>;
  getDiagnostics(): Promise<{ events: DiagnosticEvent[] }>;
  exportDiagnostics(): Promise<{ saved: boolean; filePath?: string }>;
  getConfigStatus(): Promise<ConfigStatus>;
  loadConfig(): Promise<ConfigLoadResult>;
  validateConfig(input: unknown): Promise<ConfigValidationResult>;
  saveConfig(input: unknown): Promise<ConfigValidationResult>;
  ensureBarberCalendars(): Promise<EnsureBarberCalendarsResult>;
  onStatus(callback: (status: DesktopStatusSnapshot) => void): () => void;
  onRuntimeEvent(callback: (event: { type: string; [key: string]: unknown }) => void): () => void;
}

declare global {
  interface Window {
    seresta: SerestaApi;
  }
}

export {};

const badge = document.getElementById('global-badge') as HTMLDivElement;
const detail = document.getElementById('status-detail') as HTMLParagraphElement;
const qrSection = document.getElementById('qr-section') as HTMLElement;
const qrImage = document.getElementById('qr-image') as HTMLImageElement;
const globalActionHint = document.getElementById('global-action-hint') as HTMLParagraphElement;
const mascotImg = document.getElementById('mascot-img') as HTMLImageElement | null;
const mascotMessage = document.getElementById('mascot-message') as HTMLParagraphElement | null;
const btnStart = document.getElementById('btn-start') as HTMLButtonElement;
const btnRetry = document.getElementById('btn-retry') as HTMLButtonElement;
const btnStop = document.getElementById('btn-stop') as HTMLButtonElement;
const btnRefreshDiagnostics = document.getElementById('btn-refresh-diagnostics') as HTMLButtonElement;
const btnExportDiagnostics = document.getElementById('btn-export-diagnostics') as HTMLButtonElement;
const exportResult = document.getElementById('export-result') as HTMLParagraphElement;
const diagnosticEvents = document.getElementById('diagnostic-events') as HTMLUListElement;

const componentEls = {
  whatsapp: {
    badge: document.getElementById('badge-whatsapp') as HTMLSpanElement,
    detail: document.getElementById('detail-whatsapp') as HTMLParagraphElement,
    action: document.getElementById('action-whatsapp') as HTMLButtonElement,
  },
  calendar: {
    badge: document.getElementById('badge-calendar') as HTMLSpanElement,
    detail: document.getElementById('detail-calendar') as HTMLParagraphElement,
    action: document.getElementById('action-calendar') as HTMLButtonElement,
  },
  inbox: {
    badge: document.getElementById('badge-inbox') as HTMLSpanElement,
    detail: document.getElementById('detail-inbox') as HTMLParagraphElement,
    action: document.getElementById('action-inbox') as HTMLButtonElement,
  },
} as const;

const configStatusText = document.getElementById('config-status-text') as HTMLParagraphElement;
const configStatusError = document.getElementById('config-status-error') as HTMLParagraphElement;
const btnConfigEdit = document.getElementById('btn-config-edit') as HTMLButtonElement;
const btnConfigRefresh = document.getElementById('btn-config-refresh') as HTMLButtonElement;
const configPanel = document.getElementById('config-panel') as HTMLElement;
const btnConfigClose = document.getElementById('btn-config-close') as HTMLButtonElement;
const btnAddService = document.getElementById('btn-add-service') as HTMLButtonElement;
const btnConfigValidate = document.getElementById('btn-config-validate') as HTMLButtonElement;
const btnConfigSave = document.getElementById('btn-config-save') as HTMLButtonElement;
const configFormMessage = document.getElementById('config-form-message') as HTMLParagraphElement;
const servicesList = document.getElementById('services-list') as HTMLDivElement;
const hoursList = document.getElementById('hours-list') as HTMLDivElement;
const barbersList = document.getElementById('barbers-list') as HTMLDivElement | null;
const barbersSummary = document.getElementById('barbers-summary') as HTMLDivElement | null;
const btnAddBarber = document.getElementById('btn-add-barber') as HTMLButtonElement | null;
const btnEnsureBarberCalendars = document.getElementById('btn-ensure-barber-calendars') as HTMLButtonElement | null;
const barbersEnsureStatus = document.getElementById('barbers-ensure-status') as HTMLParagraphElement | null;
const btnCloseToday = document.getElementById('btn-close-today') as HTMLButtonElement | null;
const btnOpenToday = document.getElementById('btn-open-today') as HTMLButtonElement | null;
const btnOpenCalendar = document.getElementById('btn-open-calendar') as HTMLButtonElement | null;
const quickTodayStatus = document.getElementById('quick-today-status') as HTMLParagraphElement | null;
const quickCalendarStatus = document.getElementById('quick-calendar-status') as HTMLParagraphElement | null;
const quickActionsMessage = document.getElementById('quick-actions-message') as HTMLParagraphElement | null;

let currentConfigRaw: any | undefined;

const cfgNombre = document.getElementById('cfg-nombre') as HTMLInputElement;
const cfgBusinessId = document.getElementById('cfg-businessId') as HTMLInputElement;
const cfgZonaHoraria = document.getElementById('cfg-zonaHoraria') as HTMLInputElement;
const cfgWhatsappNumero = document.getElementById('cfg-whatsappNumero') as HTMLInputElement;
const cfgCalendarId = document.getElementById('cfg-calendarId') as HTMLInputElement;

const WEEKDAYS: { key: string; label: string }[] = [
  { key: 'monday', label: 'Lunes' },
  { key: 'tuesday', label: 'Martes' },
  { key: 'wednesday', label: 'Miércoles' },
  { key: 'thursday', label: 'Jueves' },
  { key: 'friday', label: 'Viernes' },
  { key: 'saturday', label: 'Sábado' },
  { key: 'sunday', label: 'Domingo' },
];

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'negocio';
}

function updateMascot(state: RuntimeUiState, status: DesktopStatusSnapshot): void {
  if (!mascotImg || !mascotMessage) return;

  const byState: Record<
    RuntimeUiState,
    { src: string; message: string }
  > = {
    stopped: {
      src: './assets/seresta-saludando.png',
      message:
        'Hola, soy Seresta. Cuando quieras, pulsa <strong>Iniciar</strong> para poner en marcha tu asistente de citas.',
    },
    starting: {
      src: './assets/seresta-trabajando.png',
      message: 'Estoy preparando todo: WhatsApp, calendario y la bandeja. Dame un momento…',
    },
    'awaiting-whatsapp-link': {
      src: './assets/seresta-pensando.png',
      message:
        'Necesito tu ayuda: abre WhatsApp en tu teléfono y escanea el código QR para vincular este equipo.',
    },
    ready: {
      src: './assets/seresta-trabajando.png',
      message:
        '¡Todo listo! Ya estoy atendiendo los mensajes y gestionando las citas de tu negocio.',
    },
    disconnected: {
      src: './assets/seresta-pensando.png',
      message:
        'Se perdió la conexión. Puedes usar <strong>Reintentar</strong> para que vuelva a conectarme.',
    },
    error: {
      src: './assets/seresta-pensando.png',
      message:
        'Algo necesita tu atención. Revisa el mensaje de estado y, si quieres, usa <strong>Reintentar</strong>.',
    },
  };

  let info = byState[state];

  if (state === 'error' && status.components.calendar.action === 'reauthorize-calendar') {
    info = {
      src: './assets/seresta-pensando.png',
      message:
        'Google Calendar necesita autorización. Pulsa <strong>Reautorizar</strong> en la tarjeta de Calendar para continuar.',
    };
  } else if (state === 'awaiting-whatsapp-link') {
    info = byState['awaiting-whatsapp-link'];
  }

  mascotImg.src = info.src;
  mascotMessage.innerHTML = info.message;
}

function setGlobalBadge(state: RuntimeUiState): void {
  const labels: Record<RuntimeUiState, string> = {
    stopped: 'Detenido',
    starting: 'Iniciando',
    'awaiting-whatsapp-link': 'Vinculación pendiente',
    ready: 'Listo',
    disconnected: 'Desconectado',
    error: 'Requiere atención',
  };
  badge.textContent = labels[state];
  badge.className = `badge badge-${state}`;
}

async function runAction(action: ComponentStatus['action']): Promise<void> {
  if (action === 'retry') {
    await window.seresta.retryRuntime();
    return;
  }
  if (action === 'reauthorize-calendar') {
    await window.seresta.requestCalendarReauth();
  }
}

function renderComponent(
  key: keyof typeof componentEls,
  component: ComponentStatus,
): void {
  const els = componentEls[key];
  els.badge.textContent = component.label;
  els.badge.className = `pill pill-${component.state}`;
  els.detail.textContent = component.detail;

  if (component.action && component.actionLabel) {
    els.action.textContent = component.actionLabel;
    els.action.classList.remove('hidden');
    els.action.onclick = () => {
      pressFeedback(els.action);
      void withButtonLoading(els.action, 'Procesando...', async () => {
        try {
          await runAction(component.action);
        } catch (error: unknown) {
          exportResult.textContent = `No se pudo completar la acción: ${String(error)}`;
        }
      });
    };
  } else {
    els.action.classList.add('hidden');
    els.action.onclick = null;
  }
}

function applyStatus(status: DesktopStatusSnapshot): void {
  setGlobalBadge(status.state);
  updateMascot(status.state, status);
  detail.textContent = status.detail;

  const busy = status.state === 'starting';
  btnStart.disabled = busy || status.state === 'ready' || status.state === 'awaiting-whatsapp-link';
  btnRetry.disabled = busy;
  btnStop.disabled = status.state === 'stopped';

  if (status.whatsappQrDataUrl) {
    qrImage.src = status.whatsappQrDataUrl;
    qrSection.classList.remove('hidden');
  } else {
    qrImage.removeAttribute('src');
    qrSection.classList.add('hidden');
  }

  renderComponent('whatsapp', status.components.whatsapp);
  renderComponent('calendar', status.components.calendar);
  renderComponent('inbox', status.components.inbox);

  if (status.components.calendar.action === 'reauthorize-calendar') {
    globalActionHint.textContent = 'Google Calendar necesita autorización para continuar. Usa el botón «Reautorizar» en la tarjeta de Calendar.';
    globalActionHint.classList.remove('hidden');
  } else {
    globalActionHint.textContent = '';
    globalActionHint.classList.add('hidden');
  }

  void refreshDiagnostics();
}

function renderDiagnostics(events: DiagnosticEvent[]): void {
  diagnosticEvents.innerHTML = '';
  for (const event of events) {
    const li = document.createElement('li');
    li.className = `level-${event.level}`;
    const time = new Date(event.time).toLocaleString('es-CO', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    li.textContent = `${time} · ${event.message}`;
    diagnosticEvents.appendChild(li);
  }
}

async function refreshDiagnostics(): Promise<void> {
  try {
    const result = await window.seresta.getDiagnostics();
    renderDiagnostics(result.events);
  } catch {
    // Diagnóstico es informativo; no bloquear la UI si falla.
  }
}

function setConfigMessage(message: string, kind: 'info' | 'error' | 'success' = 'info'): void {
  configFormMessage.textContent = message;
  configFormMessage.className = kind === 'error' ? 'hint error-text' : kind === 'success' ? 'hint success-text' : 'hint';
}

function renderHoursRows(horariosAtencion?: any): void {
  hoursList.innerHTML = '';
  for (const day of WEEKDAYS) {
    const intervals = horariosAtencion?.[day.key];
    const first = Array.isArray(intervals) && intervals[0] ? intervals[0] : null;
    const row = document.createElement('div');
    row.className = 'hours-row';
    row.dataset.day = day.key;
    row.innerHTML = `
      <div class="day-label">${day.label}</div>
      <label class="field"><span>Abre</span><input type="time" data-role="opens" value="${first?.abreA ?? first?.opensAt ?? ''}"></label>
      <label class="field"><span>Cierra</span><input type="time" data-role="closes" value="${first?.cierraA ?? first?.closesAt ?? ''}"></label>
    `;
    hoursList.appendChild(row);
  }
}

function renderBarberHoursRows(container: HTMLElement, horariosAtencion?: any): void {
  container.innerHTML = '';
  for (const day of WEEKDAYS) {
    const intervals = horariosAtencion?.[day.key];
    const first = Array.isArray(intervals) && intervals[0] ? intervals[0] : null;
    const row = document.createElement('div');
    row.className = 'hours-row barber-hours-row';
    row.dataset.day = day.key;
    row.innerHTML = `
      <div class="day-label">${day.label}</div>
      <label class="field"><span>Abre</span><input type="time" data-role="opens" value="${first?.abreA ?? first?.opensAt ?? ''}"></label>
      <label class="field"><span>Cierra</span><input type="time" data-role="closes" value="${first?.cierraA ?? first?.closesAt ?? ''}"></label>
    `;
    container.appendChild(row);
  }
}

function renderBarberRow(barber?: any): void {
  if (!barbersList) return;
  const card = document.createElement('div');
  card.className = 'barber-card';
  const active = barber?.activo ?? barber?.active ?? true;
  const serviceIds: string[] = Array.isArray(barber?.serviceIds) ? barber.serviceIds : [];
  const hasCustomHours = !!(barber?.horariosAtencion || barber?.businessHours);
  card.innerHTML = `
    <div class="barber-card-main">
      <label class="field"><span>Nombre</span><input type="text" data-role="nombre" value="${barber?.nombre ?? barber?.name ?? ''}" placeholder="Ej: Carlos"></label>
      <label class="field"><span>ID</span><input type="text" data-role="id" value="${barber?.id ?? ''}" placeholder="auto"></label>
      <label class="field"><span>ID/Correo de calendario</span><input type="text" data-role="calendarId" value="${barber?.calendarId ?? barber?.googleCalendarId ?? ''}" placeholder="...@group.calendar.google.com"></label>
      <label class="field"><span>Email para compartir</span><input type="text" data-role="email" value="${barber?.email ?? barber?.shareEmail ?? ''}" placeholder="barbero@gmail.com"></label>
      <label class="field field-checkbox"><span>Activo</span><input type="checkbox" data-role="activo" ${active ? 'checked' : ''}></label>
      <div class="row-actions barber-actions">
        <button type="button" class="btn btn-small btn-secondary" data-role="open-cal">Abrir calendario</button>
        <button type="button" class="btn btn-small btn-danger" data-role="remove">Quitar</button>
      </div>
    </div>
    <div class="barber-card-extra">
      <label class="field field-wide"><span>Servicios permitidos (IDs separados por coma; vacío = todos los activos)</span><input type="text" data-role="serviceIds" value="${serviceIds.join(', ')}" placeholder="Ej: corte, barba"></label>
      <label class="field field-checkbox field-wide"><span><input type="checkbox" data-role="custom-hours-toggle" ${hasCustomHours ? 'checked' : ''}> Horario personalizado para este barbero</span></label>
      <div class="barber-custom-hours ${hasCustomHours ? '' : 'hidden'}" data-role="custom-hours"></div>
      <p class="hint">Si no defines horario personalizado, hereda el horario general del negocio (los cierres generales siempre aplican).</p>
    </div>
  `;
  const openBtn = card.querySelector('[data-role="open-cal"]') as HTMLButtonElement | null;
  openBtn?.addEventListener('click', () => {
    const cal = (card.querySelector('[data-role="calendarId"]') as HTMLInputElement).value.trim();
    if (cal) openCalendarLink(cal, openBtn);
    else pressFeedback(openBtn);
  });
  card.querySelector('[data-role="remove"]')?.addEventListener('click', () => card.remove());
  const hoursContainer = card.querySelector('[data-role="custom-hours"]') as HTMLElement;
  renderBarberHoursRows(hoursContainer, barber?.horariosAtencion ?? barber?.businessHours);
  const toggle = card.querySelector('[data-role="custom-hours-toggle"]') as HTMLInputElement;
  toggle.addEventListener('change', () => {
    hoursContainer.classList.toggle('hidden', !toggle.checked);
  });
  barbersList.appendChild(card);
}

function collectBarbers(): any[] {
  if (!barbersList) return Array.isArray(currentConfigRaw?.barberos) ? currentConfigRaw.barberos : [];
  const cards = Array.from(barbersList.querySelectorAll('.barber-card'));
  return cards.map((card, index) => {
    const nombre = (card.querySelector('[data-role="nombre"]') as HTMLInputElement).value.trim();
    const idRaw = (card.querySelector('[data-role="id"]') as HTMLInputElement).value.trim();
    const calendarId = (card.querySelector('[data-role="calendarId"]') as HTMLInputElement).value.trim();
    const email = (card.querySelector('[data-role="email"]') as HTMLInputElement)?.value.trim() ?? '';
    const activo = (card.querySelector('[data-role="activo"]') as HTMLInputElement).checked;
    const serviceIdsRaw = (card.querySelector('[data-role="serviceIds"]') as HTMLInputElement)?.value ?? '';
    const customHoursEnabled = (card.querySelector('[data-role="custom-hours-toggle"]') as HTMLInputElement)?.checked ?? false;
    const id = idRaw || slugify(nombre) || `barbero-${index + 1}`;
    const existing = Array.isArray(currentConfigRaw?.barberos) ? currentConfigRaw.barberos[index] : undefined;
    const preserved: any = existing ? { ...existing } : {};
    const out: any = { ...preserved, id, nombre, activo };

    if (calendarId) out.calendarId = calendarId; else delete out.calendarId;
    if (email) out.email = email; else { delete out.email; delete out.shareEmail; }

    const serviceIds = serviceIdsRaw.split(',').map((s) => s.trim()).filter(Boolean);
    if (serviceIds.length > 0) out.serviceIds = serviceIds; else delete out.serviceIds;

    if (customHoursEnabled) {
      const horariosAtencion: Record<string, { abreA: string; cierraA: string }[]> = {};
      const hoursContainer = card.querySelector('[data-role="custom-hours"]') as HTMLElement;
      for (const row of Array.from(hoursContainer.querySelectorAll('.barber-hours-row'))) {
        const day = (row as HTMLElement).dataset.day as string;
        const abreA = (row.querySelector('[data-role="opens"]') as HTMLInputElement).value;
        const cierraA = (row.querySelector('[data-role="closes"]') as HTMLInputElement).value;
        if (abreA && cierraA) horariosAtencion[day] = [{ abreA, cierraA }];
      }
      if (Object.keys(horariosAtencion).length > 0) out.horariosAtencion = horariosAtencion; else delete out.horariosAtencion;
    } else {
      delete out.horariosAtencion;
      delete out.businessHours;
    }

    // preservar calendarUrl si existe y coincide; si cambió calendarId se recalculará al asegurar
    if (out.calendarId && preserved.calendarId !== out.calendarId) {
      delete out.calendarUrl;
    }
    return out;
  }).filter((b) => b.nombre || b.id);
}

function renderServiceRow(service?: any): void {
  const row = document.createElement('div');
  row.className = 'service-row';
  row.innerHTML = `
    <label class="field"><span>Nombre</span><input type="text" data-role="nombre" value="${service?.nombre ?? service?.name ?? ''}" placeholder="Ej: Corte"></label>
    <label class="field"><span>Duración (min)</span><input type="number" min="1" step="1" data-role="duracionMinutos" value="${service?.duracionMinutos ?? service?.durationMinutes ?? 30}"></label>
    <label class="field"><span>Precio</span><input type="number" min="0" step="1" data-role="precio" value="${service?.precio ?? service?.price ?? 0}"></label>
    <label class="field"><span>Activo</span><input type="checkbox" data-role="activo" ${service?.activo ?? service?.active ?? true ? 'checked' : ''}></label>
    <div class="row-actions"><button type="button" class="btn btn-small btn-danger" data-role="remove">Quitar</button></div>
  `;
  row.querySelector('[data-role="remove"]')?.addEventListener('click', () => row.remove());
  servicesList.appendChild(row);
}

async function toggleBarberActive(barberId: string, active: boolean): Promise<void> {
  const config = await loadCurrentConfig();
  if (!config || !Array.isArray(config.barberos)) return;
  const nextBarbers = config.barberos.map((b: any) => (b.id === barberId ? { ...b, activo: active, active } : b));
  const result = await window.seresta.saveConfig({ ...config, barberos: nextBarbers });
  if (!result.valid) throw new Error(result.error ?? 'No se pudo guardar');
  await refreshConfigStatus();
}

async function toggleBarberTodayClosure(barberId: string, close: boolean): Promise<void> {
  const config = await loadCurrentConfig();
  if (!config || !Array.isArray(config.barberos)) return;
  const today = todayInTimeZone(config.zonaHoraria);
  const nextBarbers = config.barberos.map((b: any) => {
    if (b.id !== barberId) return b;
    const closures: any[] = Array.isArray(b.cierres ?? b.closures) ? [...(b.cierres ?? b.closures)] : [];
    const idx = closures.findIndex((c) => getClosureDate(c) === today);
    if (close) {
      if (idx === -1) closures.push({ fecha: today, motivo: 'Hoy no trabaja' });
    } else {
      if (idx !== -1) closures.splice(idx, 1);
    }
    const next = { ...b };
    if (closures.length > 0) next.cierres = closures; else delete next.cierres;
    delete next.closures;
    return next;
  });
  const result = await window.seresta.saveConfig({ ...config, barberos: nextBarbers });
  if (!result.valid) throw new Error(result.error ?? 'No se pudo guardar');
  await refreshConfigStatus();
}

function renderBarbersSummary(config?: any): void {
  if (!barbersSummary) return;
  barbersSummary.innerHTML = '';
  const barbers = Array.isArray(config?.barberos) ? config.barberos : [];
  if (barbers.length === 0) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'Aún no hay barberos registrados. Puedes agregarlos en «Abrir configuración».';
    barbersSummary.appendChild(p);
    return;
  }
  const today = todayInTimeZone(config?.zonaHoraria);
  for (const b of barbers) {
    const item = document.createElement('div');
    item.className = 'barber-summary-item barber-summary-item-rich';
    const cal = b?.calendarId ?? b?.googleCalendarId;
    const calUrl = b?.calendarUrl;
    const active = b?.activo ?? b?.active ?? true;
    const closures = Array.isArray(b?.cierres ?? b?.closures) ? (b.cierres ?? b.closures) : [];
    const closedToday = closures.some((c: any) => getClosureDate(c) === today);

    const info = document.createElement('div');
    info.className = 'barber-summary-info';
    info.innerHTML = `<strong>${b?.nombre ?? b?.name ?? b?.id ?? 'Barbero'}</strong>`;
    const badges = document.createElement('div');
    badges.className = 'barber-badges';
    const activePill = document.createElement('span');
    activePill.className = `pill ${active ? 'pill-ok' : 'pill-idle'}`;
    activePill.textContent = active ? 'Activo' : 'Inactivo';
    badges.appendChild(activePill);
    if (closedToday) {
      const offPill = document.createElement('span');
      offPill.className = 'pill pill-warning';
      offPill.textContent = 'Hoy no trabaja';
      badges.appendChild(offPill);
    }
    info.appendChild(badges);
    item.appendChild(info);

    const actions = document.createElement('div');
    actions.className = 'barber-summary-actions';

    const calValue = typeof cal === 'string' && cal.trim() ? cal.trim() : '';
    if (calValue || (typeof calUrl === 'string' && calUrl.trim())) {
      const link = document.createElement('button');
      link.className = 'btn btn-small btn-secondary';
      link.type = 'button';
      link.textContent = 'Abrir calendario';
      link.addEventListener('click', () => {
        const url = typeof calUrl === 'string' && calUrl.trim() ? calUrl.trim() : '';
        if (url && /^https?:\/\//.test(url)) {
          const now = Date.now();
          if (now - lastCalendarOpenAt < 1200) { pressFeedback(link); return; }
          lastCalendarOpenAt = now;
          pressFeedback(link);
          link.disabled = true;
          window.setTimeout(() => { link.disabled = false; }, 1200);
          window.open(url, '_blank', 'noopener,noreferrer');
        } else {
          openCalendarLink(calValue, link);
        }
      });
      actions.appendChild(link);
    }

    const todayBtn = document.createElement('button');
    todayBtn.className = 'btn btn-small btn-secondary';
    todayBtn.type = 'button';
    todayBtn.textContent = closedToday ? 'Disponible hoy' : 'Hoy no trabaja';
    todayBtn.addEventListener('click', () => {
      void withButtonLoading(todayBtn, 'Guardando...', async () => {
        try { await toggleBarberTodayClosure(String(b.id), !closedToday); }
        catch (e) { setQuickActionsMessage(`No se pudo actualizar: ${String(e)}`, 'error'); }
      });
    });
    actions.appendChild(todayBtn);

    const activeBtn = document.createElement('button');
    activeBtn.className = 'btn btn-small btn-ghost';
    activeBtn.type = 'button';
    activeBtn.textContent = active ? 'Desactivar' : 'Activar';
    activeBtn.title = active ? 'Desactiva para nuevas reservas (baja segura, conserva historial)' : 'Activa para nuevas reservas';
    activeBtn.addEventListener('click', () => {
      void withButtonLoading(activeBtn, 'Guardando...', async () => {
        try { await toggleBarberActive(String(b.id), !active); }
        catch (e) { setQuickActionsMessage(`No se pudo actualizar: ${String(e)}`, 'error'); }
      });
    });
    actions.appendChild(activeBtn);

    item.appendChild(actions);
    barbersSummary.appendChild(item);
  }
}

function fillConfigForm(config?: any): void {
  currentConfigRaw = config ? { ...config } : undefined;
  cfgNombre.value = config?.nombre ?? '';
  cfgBusinessId.value = config?.businessId ?? '';
  cfgZonaHoraria.value = config?.zonaHoraria ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'America/Bogota';
  cfgWhatsappNumero.value = config?.whatsappNumero ?? '';
  cfgCalendarId.value = config?.calendarId ?? '';

  servicesList.innerHTML = '';
  const services = Array.isArray(config?.servicios) && config.servicios.length > 0 ? config.servicios : [{ nombre: '', duracionMinutos: 30, precio: 0, activo: true }];
  for (const service of services) renderServiceRow(service);

  renderHoursRows(config?.horariosAtencion);
  if (barbersList) {
    barbersList.innerHTML = '';
    const barbers = Array.isArray(config?.barberos) ? config.barberos : [];
    for (const b of barbers) renderBarberRow(b);
  }
  updateQuickActionsInfo(config);
}

function collectDraft(): any {
  const businessId = cfgBusinessId.value.trim() || slugify(cfgNombre.value);
  const servicios = Array.from(servicesList.querySelectorAll('.service-row')).map((row, index) => {
    const nombre = (row.querySelector('[data-role="nombre"]') as HTMLInputElement).value.trim();
    const duracion = Number((row.querySelector('[data-role="duracionMinutos"]') as HTMLInputElement).value);
    const precio = Number((row.querySelector('[data-role="precio"]') as HTMLInputElement).value);
    const activo = (row.querySelector('[data-role="activo"]') as HTMLInputElement).checked;
    const existing = Array.isArray(currentConfigRaw?.servicios) ? currentConfigRaw.servicios[index] : undefined;
    const id = (existing?.id as string | undefined) || slugify(nombre) || `servicio-${index + 1}`;
    return { id, nombre, precio, duracionMinutos: duracion, activo, businessId };
  });

  const horariosAtencion: Record<string, { abreA: string; cierraA: string }[]> = {};
  for (const row of Array.from(hoursList.querySelectorAll('.hours-row'))) {
    const day = (row as HTMLElement).dataset.day as string;
    const abreA = (row.querySelector('[data-role="opens"]') as HTMLInputElement).value;
    const cierraA = (row.querySelector('[data-role="closes"]') as HTMLInputElement).value;
    if (abreA && cierraA) {
      horariosAtencion[day] = [{ abreA, cierraA }];
    }
  }

  const preserved: any = currentConfigRaw ? { ...currentConfigRaw } : {};
  const barberos = collectBarbers();
  const draft: any = {
    ...preserved,
    businessId,
    nombre: cfgNombre.value.trim(),
    zonaHoraria: cfgZonaHoraria.value.trim(),
    whatsappNumero: cfgWhatsappNumero.value.trim(),
    calendarId: cfgCalendarId.value.trim(),
    servicios,
    horariosAtencion,
  };
  if (barberos.length > 0) {
    draft.barberos = barberos;
    const firstActive = barberos.find((b) => b.activo && b.calendarId);
    if (!draft.calendarId && firstActive?.calendarId) {
      draft.calendarId = firstActive.calendarId;
    }
  } else {
    delete draft.barberos;
  }
  return draft;
}

function todayInTimeZone(timeZone?: string): string {
  try {
    const tz = timeZone && timeZone.trim() ? timeZone.trim() : Intl.DateTimeFormat().resolvedOptions().timeZone;
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function getClosureDate(entry: any): string | undefined {
  const value = entry?.fecha ?? entry?.date;
  return typeof value === 'string' ? value : undefined;
}

function updateQuickActionsInfo(config?: any): void {
  if (quickCalendarStatus) {
    const cal = config?.calendarId;
    if (typeof cal === 'string' && cal.trim()) {
      quickCalendarStatus.textContent = `Calendario principal configurado.`;
    } else {
      quickCalendarStatus.textContent = 'Aún no hay un calendario configurado.';
    }
  }
  if (quickTodayStatus) {
    const tz = config?.zonaHoraria;
    const today = todayInTimeZone(typeof tz === 'string' ? tz : undefined);
    const closures = Array.isArray(config?.cierres) ? config.cierres : [];
    const closed = closures.some((c: any) => getClosureDate(c) === today);
    quickTodayStatus.textContent = closed
      ? `Hoy (${today}) está marcado como cerrado.`
      : `Hoy (${today}) está abierto según cierres.`;
  }
  renderBarbersSummary(config);
}

function setQuickActionsMessage(message: string, kind: 'info' | 'error' | 'success' = 'info'): void {
  if (!quickActionsMessage) return;
  quickActionsMessage.textContent = message;
  quickActionsMessage.className = kind === 'error' ? 'hint error-text' : kind === 'success' ? 'hint success-text' : 'hint';
}

function pressFeedback(button: HTMLElement, ms = 180): void {
  button.classList.add('is-pressed');
  window.setTimeout(() => button.classList.remove('is-pressed'), ms);
}

let lastCalendarOpenAt = 0;
function openCalendarLink(cal: string, button?: HTMLButtonElement): boolean {
  const value = cal.trim();
  if (!value) return false;
  const now = Date.now();
  if (now - lastCalendarOpenAt < 1200) {
    if (button) pressFeedback(button);
    return false;
  }
  lastCalendarOpenAt = now;
  if (button) {
    pressFeedback(button);
    button.disabled = true;
    window.setTimeout(() => { button.disabled = false; }, 1200);
  }
  const url = `https://calendar.google.com/calendar/u/0/r?cid=${encodeURIComponent(value)}`;
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
}

async function loadCurrentConfig(): Promise<any | undefined> {
  const loaded = await window.seresta.loadConfig();
  if (loaded.error) throw new Error(loaded.error);
  if (!loaded.exists || !loaded.config) return undefined;
  return loaded.config;
}

async function toggleTodayClosure(close: boolean): Promise<void> {
  setQuickActionsMessage(close ? 'Marcando hoy como cerrado...' : 'Reabriendo hoy...');
  try {
    const config = await loadCurrentConfig();
    if (!config) {
      setQuickActionsMessage('No hay configuración guardada. Crea la configuración primero.', 'error');
      return;
    }
    const today = todayInTimeZone(config.zonaHoraria);
    const closures: any[] = Array.isArray(config.cierres) ? [...config.cierres] : [];
    const idx = closures.findIndex((c) => getClosureDate(c) === today);
    if (close) {
      if (idx === -1) closures.push({ fecha: today, motivo: 'Cierre desde acciones rápidas' });
    } else {
      if (idx !== -1) closures.splice(idx, 1);
    }
    const next = { ...config, cierres: closures };
    const result = await window.seresta.saveConfig(next);
    if (!result.valid) {
      setQuickActionsMessage(result.error ?? 'No se pudo guardar el cambio.', 'error');
      return;
    }
    currentConfigRaw = next;
    fillConfigForm(next);
    await refreshConfigStatus();
    setQuickActionsMessage(
      close ? `Listo: hoy (${today}) marcado como cerrado.` : `Listo: hoy (${today}) quedó abierto.`,
      'success',
    );
  } catch (error) {
    setQuickActionsMessage(`No se pudo actualizar: ${String(error)}`, 'error');
  }
}

async function refreshConfigStatus(): Promise<void> {
  try {
    const status = await window.seresta.getConfigStatus();
    if (!status.exists) {
      configStatusText.textContent = 'No encontré una configuración. Te ayudo a crearla: pulsa «Abrir configuración».';
      configStatusError.classList.add('hidden');
      updateQuickActionsInfo(undefined);
      return;
    }
    if (status.valid) {
      configStatusText.textContent = `Configuración lista: ${status.businessName ?? 'negocio configurado'}. Ya puedes iniciar cuando quieras.`;
      configStatusError.textContent = '';
      configStatusError.classList.add('hidden');
    } else {
      configStatusText.textContent = 'Encontré la configuración, pero necesita algunos ajustes antes de iniciar.';
      configStatusError.textContent = status.error ?? 'Revisa los datos del negocio en «Abrir configuración».';
      configStatusError.classList.remove('hidden');
    }
    try {
      const loaded = await window.seresta.loadConfig();
      if (loaded.exists && loaded.config) {
        currentConfigRaw = loaded.config;
        updateQuickActionsInfo(loaded.config);
      }
    } catch {
      // informativo
    }
  } catch (error) {
    configStatusText.textContent = 'No pude comprobar la configuración en este momento.';
    configStatusError.textContent = String(error);
    configStatusError.classList.remove('hidden');
  }
}

async function openConfigEditor(): Promise<void> {
  setConfigMessage('');
  try {
    const loaded = await window.seresta.loadConfig();
    if (loaded.error) {
      setConfigMessage(`No se pudo leer la configuración actual: ${loaded.error}`, 'error');
      fillConfigForm(currentConfigRaw);
    } else {
      fillConfigForm(loaded.config);
    }
  } catch {
    fillConfigForm(currentConfigRaw);
  }
  configPanel.classList.remove('hidden');
}

window.seresta.onStatus(applyStatus);

btnStart.addEventListener('click', () => {
  exportResult.textContent = '';
  void withButtonLoading(btnStart, 'Iniciando...', async () => {
    try {
      await window.seresta.startRuntime();
    } catch (error: unknown) {
      exportResult.textContent = `No se pudo iniciar: ${String(error)}`;
      throw error;
    }
  }).catch(() => {});
});

btnRetry.addEventListener('click', () => {
  exportResult.textContent = '';
  void withButtonLoading(btnRetry, 'Reintentando...', async () => {
    try {
      await window.seresta.retryRuntime();
    } catch (error: unknown) {
      exportResult.textContent = `No se pudo reintentar: ${String(error)}`;
      throw error;
    }
  }).catch(() => {});
});

btnStop.addEventListener('click', () => {
  exportResult.textContent = '';
  void withButtonLoading(btnStop, 'Deteniendo...', async () => {
    try {
      await window.seresta.stopRuntime();
    } catch (error: unknown) {
      exportResult.textContent = `No se pudo detener: ${String(error)}`;
      throw error;
    }
  }).catch(() => {});
});

btnRefreshDiagnostics.addEventListener('click', () => {
  pressFeedback(btnRefreshDiagnostics);
  void withButtonLoading(btnRefreshDiagnostics, 'Actualizando...', async () => refreshDiagnostics());
});

btnExportDiagnostics.addEventListener('click', () => {
  exportResult.textContent = '';
  pressFeedback(btnExportDiagnostics);
  void withButtonLoading(btnExportDiagnostics, 'Exportando...', async () => {
    try {
      const result = await window.seresta.exportDiagnostics();
      exportResult.textContent = result.saved
        ? `Diagnóstico exportado: ${result.filePath ?? 'archivo guardado'}.`
        : 'Exportación cancelada.';
    } catch (error: unknown) {
      exportResult.textContent = `No se pudo exportar el diagnóstico: ${String(error)}`;
    }
  });
});

btnConfigRefresh.addEventListener('click', () => {
  pressFeedback(btnConfigRefresh);
  void withButtonLoading(btnConfigRefresh, 'Actualizando...', async () => refreshConfigStatus());
});
btnConfigEdit.addEventListener('click', () => {
  pressFeedback(btnConfigEdit);
  void openConfigEditor();
});
btnConfigClose.addEventListener('click', () => {
  pressFeedback(btnConfigClose);
  configPanel.classList.add('hidden');
});
btnAddService.addEventListener('click', () => {
  pressFeedback(btnAddService);
  renderServiceRow({ nombre: '', duracionMinutos: 30, precio: 0, activo: true });
});
btnAddBarber?.addEventListener('click', () => {
  if (btnAddBarber) pressFeedback(btnAddBarber);
  renderBarberRow({ nombre: '', activo: true });
});

configPanel.addEventListener('click', (event) => {
  if (event.target === configPanel) configPanel.classList.add('hidden');
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !configPanel.classList.contains('hidden')) {
    configPanel.classList.add('hidden');
  }
});

btnCloseToday?.addEventListener('click', () => {
  void withButtonLoading(btnCloseToday, 'Guardando...', async () => toggleTodayClosure(true));
});
btnOpenToday?.addEventListener('click', () => {
  void withButtonLoading(btnOpenToday, 'Guardando...', async () => toggleTodayClosure(false));
});

btnEnsureBarberCalendars?.addEventListener('click', () => {
  if (!btnEnsureBarberCalendars) return;
  if (barbersEnsureStatus) {
    barbersEnsureStatus.textContent = 'Conectando con Google Calendar y creando calendarios faltantes...';
    barbersEnsureStatus.className = 'hint';
  }
  void withButtonLoading(btnEnsureBarberCalendars, 'Creando...', async () => {
    try {
      const result = await window.seresta.ensureBarberCalendars();
      if (result.ok) {
        if (barbersEnsureStatus) {
          barbersEnsureStatus.textContent = result.createdCount > 0
            ? `Listo: se crearon ${result.createdCount} calendario(s) y se guardó la configuración.`
            : result.updated
              ? 'Configuración actualizada (enlaces de calendario).'
              : 'No había calendarios pendientes por crear.';
          barbersEnsureStatus.className = 'hint success-text';
        }
      } else {
        const details = result.errors.map((e) => `${e.barberId}: ${e.message}`).join(' | ');
        if (barbersEnsureStatus) {
          barbersEnsureStatus.textContent = [result.error, details].filter(Boolean).join(' ');
          barbersEnsureStatus.className = 'hint error-text';
        }
      }
      await refreshConfigStatus();
    } catch (error) {
      if (barbersEnsureStatus) {
        barbersEnsureStatus.textContent = `No se pudieron crear los calendarios: ${String(error)}`;
        barbersEnsureStatus.className = 'hint error-text';
      }
    }
  });
});
btnOpenCalendar?.addEventListener('click', () => {
  const cal = currentConfigRaw?.calendarId ?? cfgCalendarId.value;
  if (typeof cal === 'string' && cal.trim()) {
    const opened = openCalendarLink(cal, btnOpenCalendar ?? undefined);
    if (opened) {
      setQuickActionsMessage('Abrí el calendario en tu navegador (si no pasa al frente, revisa la ventana del navegador).', 'success');
    }
  } else {
    if (btnOpenCalendar) pressFeedback(btnOpenCalendar);
    setQuickActionsMessage('Configura primero el ID de Google Calendar.', 'error');
  }
});

async function withButtonLoading(button: HTMLButtonElement, loadingText: string, work: () => Promise<void>): Promise<void> {
  if (button.disabled) return;
  const original = button.textContent;
  button.disabled = true;
  button.classList.add('is-loading');
  button.textContent = loadingText;
  try {
    await work();
  } finally {
    button.classList.remove('is-loading');
    button.textContent = original;
    button.disabled = false;
  }
}

btnConfigValidate.addEventListener('click', () => {
  const draft = collectDraft();
  void withButtonLoading(btnConfigValidate, 'Validando...', async () => {
    const result = await window.seresta.validateConfig(draft);
    if (result.valid) setConfigMessage('La configuración es válida. Puedes guardarla.', 'success');
    else setConfigMessage(result.error ?? 'La configuración no es válida.', 'error');
  });
});

btnConfigSave.addEventListener('click', () => {
  const draft = collectDraft();
  void withButtonLoading(btnConfigSave, 'Guardando...', async () => {
    setConfigMessage('Guardando configuración...');
    try {
      const result = await window.seresta.saveConfig(draft);
      if (result.valid) {
        setConfigMessage('Configuración guardada correctamente. Puedes iniciar el servicio cuando estés listo.', 'success');
        currentConfigRaw = draft;
        configPanel.classList.add('hidden');
        await refreshConfigStatus();
      } else {
        setConfigMessage(result.error ?? 'No se pudo guardar la configuración.', 'error');
      }
    } catch (error: unknown) {
      setConfigMessage(`No se pudo guardar la configuración: ${String(error)}`, 'error');
    }
  });
});

void window.seresta.getStatus().then(applyStatus);
void refreshDiagnostics();
void refreshConfigStatus();
fillConfigForm(undefined);
renderHoursRows(undefined);
