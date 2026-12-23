/**
 * Modelo tipado e inmutable para leer y editar el borrador de `negocio.json`
 * desde la interfaz de escritorio, sin usar `any` ni acoplar reglas del núcleo.
 *
 * Importante: al editar listas (servicios y barberos), los metadatos previos
 * (`id`, `cierres`, `calendarUrl`, `aliases`, `descripcion`, etc.) se preservan
 * buscando por `originalId` (identidad estable), nunca por posición `[index]`.
 */

import { normalizeUiBusinessType } from './business-profile-ui.js';

export type JsonObject = Record<string, unknown>;

export type WeekdayKey =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export const WEEKDAYS: ReadonlyArray<{ key: WeekdayKey; label: string; shortLabel: string }> = [
  { key: 'monday', label: 'Lunes', shortLabel: 'Lun' },
  { key: 'tuesday', label: 'Martes', shortLabel: 'Mar' },
  { key: 'wednesday', label: 'Miércoles', shortLabel: 'Mié' },
  { key: 'thursday', label: 'Jueves', shortLabel: 'Jue' },
  { key: 'friday', label: 'Viernes', shortLabel: 'Vie' },
  { key: 'saturday', label: 'Sábado', shortLabel: 'Sáb' },
  { key: 'sunday', label: 'Domingo', shortLabel: 'Dom' },
];

/** Zonas horarias sugeridas en el asistente de primera ejecución y en Configuración. */
export const COMMON_TIMEZONES = [
  'America/Bogota',
  'America/Mexico_City',
  'America/Lima',
  'America/Santiago',
  'America/Argentina/Buenos_Aires',
  'America/Caracas',
  'America/Panama',
  'America/Guayaquil',
  'Europe/Madrid',
] as const;

export const TIMEZONE_LABELS: Readonly<Record<(typeof COMMON_TIMEZONES)[number], string>> = {
  'America/Bogota': 'Colombia (Bogotá)',
  'America/Mexico_City': 'México (Ciudad de México)',
  'America/Lima': 'Perú (Lima)',
  'America/Santiago': 'Chile (Santiago)',
  'America/Argentina/Buenos_Aires': 'Argentina (Buenos Aires)',
  'America/Caracas': 'Venezuela (Caracas)',
  'America/Panama': 'Panamá',
  'America/Guayaquil': 'Ecuador (Guayaquil / Quito)',
  'Europe/Madrid': 'España (Madrid)',
};

export interface HoursIntervalDraft {
  uid: string;
  opensAt: string;
  closesAt: string;
}

export type WeeklyHoursDraft = Record<WeekdayKey, HoursIntervalDraft[]>;

export interface ServiceDraft {
  uid: string;
  /** ID original en `negocio.json` para preservar metadatos aunque cambie de orden. */
  originalId?: string;
  id: string;
  name: string;
  durationMinutes: number;
  price: number;
  active: boolean;
}

export interface BarberDraft {
  uid: string;
  /** ID original en `negocio.json` para preservar `cierres`, `calendarUrl`, etc. */
  originalId?: string;
  id: string;
  name: string;
  active: boolean;
  calendarId: string;
  email: string;
  /** Vacío = atiende todos los servicios activos del negocio. */
  serviceIds: string[];
  hasCustomHours: boolean;
  customHours: WeeklyHoursDraft;
}

export interface BusinessFormDraft {
  name: string;
  businessId: string;
  timeZone: string;
  whatsappNumber: string;
  calendarId: string;
  businessType: string;
  staffLabelSingular: string;
  staffLabelPlural: string;
  services: ServiceDraft[];
  businessHours: WeeklyHoursDraft;
  barbers: BarberDraft[];
}

export interface BarberSummary {
  id: string;
  name: string;
  active: boolean;
  email?: string;
  calendarId?: string;
  calendarUrl?: string;
  closedToday: boolean;
  hasCustomHours: boolean;
  serviceIds: string[];
}

let uidCounter = 0;
export function createDraftUid(prefix = 'row'): string {
  uidCounter += 1;
  return `${prefix}-${uidCounter}`;
}

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(source: JsonObject, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

function readNumber(source: JsonObject, fallback: number, ...keys: string[]): number {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return fallback;
}

function readBoolean(source: JsonObject, fallback: boolean, ...keys: string[]): boolean {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'boolean') return value;
  }
  return fallback;
}

function readObjectArray(source: JsonObject, ...keys: string[]): JsonObject[] {
  for (const key of keys) {
    const value = source[key];
    if (Array.isArray(value)) return value.filter(isObject);
  }
  return [];
}

function readStringArray(source: JsonObject, ...keys: string[]): string[] {
  for (const key of keys) {
    const value = source[key];
    if (Array.isArray(value)) {
      return value
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean);
    }
  }
  return [];
}

export function slugify(text: string, fallback = 'item'): string {
  const slug = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || fallback;
}

function allocateUniqueId(preferred: string, used: Set<string>): string {
  if (!used.has(preferred)) {
    used.add(preferred);
    return preferred;
  }
  let suffix = 2;
  while (used.has(`${preferred}-${suffix}`)) {
    suffix += 1;
  }
  const candidate = `${preferred}-${suffix}`;
  used.add(candidate);
  return candidate;
}

export function readBusinessName(config: JsonObject | undefined): string | undefined {
  return config ? readString(config, 'nombre', 'name') : undefined;
}

export function readTimeZone(config: JsonObject | undefined): string | undefined {
  return config ? readString(config, 'zonaHoraria', 'timeZone') : undefined;
}

export function readMainCalendarId(config: JsonObject | undefined): string | undefined {
  return config ? readString(config, 'calendarId') : undefined;
}

export function readBusinessType(config: JsonObject | undefined): string | undefined {
  return config ? readString(config, 'tipoNegocio', 'businessType') : undefined;
}

export function readCustomStaffLabel(config: JsonObject | undefined): { singular: string; plural: string } {
  if (!config) return { singular: '', plural: '' };
  return readStaffLabelDraft(config);
}

/** Fecha calendario `YYYY-MM-DD` de hoy en la zona horaria del negocio. */
export function todayInTimeZone(timeZone?: string): string {
  const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Bogota';
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone && timeZone.trim() ? timeZone.trim() : systemZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: systemZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  }
  return formatter.format(new Date());
}

/** Fecha legible en español sin desfase por zona horaria, p. ej. «lunes, 7 de diciembre». */
export function formatCalendarDate(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  const year = parts[0] ?? 2026;
  const month = parts[1] ?? 1;
  const day = parts[2] ?? 1;
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat('es-CO', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(date);
}

function closureDate(entry: JsonObject): string | undefined {
  return readString(entry, 'fecha', 'date');
}

function hasClosureOn(entries: JsonObject[], isoDate: string): boolean {
  return entries.some((entry) => closureDate(entry) === isoDate);
}

function toggleClosure(entries: JsonObject[], isoDate: string, closed: boolean, reason: string): JsonObject[] {
  const withoutDate = entries.filter((entry) => closureDate(entry) !== isoDate);
  return closed ? [...withoutDate, { fecha: isoDate, motivo: reason }] : withoutDate;
}

export function isBusinessClosedOn(config: JsonObject | undefined, isoDate: string): boolean {
  return config ? hasClosureOn(readObjectArray(config, 'cierres', 'closures'), isoDate) : false;
}

export function withBusinessClosure(config: JsonObject, isoDate: string, closed: boolean): JsonObject {
  const closures = toggleClosure(
    readObjectArray(config, 'cierres', 'closures'),
    isoDate,
    closed,
    'Cierre desde acciones rápidas de Seresta',
  );
  const next: JsonObject = { ...config, cierres: closures };
  delete next.closures;
  return next;
}

function readBarberEntries(config: JsonObject): JsonObject[] {
  return readObjectArray(config, 'barberos', 'barbers');
}

export function readBarbers(config: JsonObject | undefined, isoDate: string): BarberSummary[] {
  if (!config) return [];
  return readBarberEntries(config).flatMap((entry) => {
    const id = readString(entry, 'id');
    if (!id) return [];
    return [
      {
        id,
        name: readString(entry, 'nombre', 'name') ?? id,
        active: readBoolean(entry, true, 'activo', 'active'),
        email: readString(entry, 'email', 'shareEmail'),
        calendarId: readString(entry, 'calendarId', 'googleCalendarId'),
        calendarUrl: readString(entry, 'calendarUrl'),
        closedToday: hasClosureOn(readObjectArray(entry, 'cierres', 'closures'), isoDate),
        hasCustomHours: isObject(entry.horariosAtencion) || isObject(entry.businessHours),
        serviceIds: readStringArray(entry, 'serviceIds'),
      },
    ];
  });
}

function mapBarber(config: JsonObject, barberId: string, change: (entry: JsonObject) => JsonObject): JsonObject {
  const entries = readBarberEntries(config);
  if (!entries.some((entry) => readString(entry, 'id') === barberId)) {
    throw new Error('No encontré a esa persona en la configuración guardada. Actualiza la pantalla e inténtalo de nuevo.');
  }
  const next: JsonObject = {
    ...config,
    barberos: entries.map((entry) => (readString(entry, 'id') === barberId ? change(entry) : entry)),
  };
  delete next.barbers;
  return next;
}

export function withBarberClosure(config: JsonObject, barberId: string, isoDate: string, closed: boolean): JsonObject {
  return mapBarber(config, barberId, (entry) => {
    const closures = toggleClosure(readObjectArray(entry, 'cierres', 'closures'), isoDate, closed, 'Hoy no trabaja');
    const next: JsonObject = { ...entry };
    delete next.closures;
    if (closures.length > 0) next.cierres = closures;
    else delete next.cierres;
    return next;
  });
}

/** Activar o desactivar es una baja segura: conserva historial y calendario remoto. */
export function withBarberActive(config: JsonObject, barberId: string, active: boolean): JsonObject {
  return mapBarber(config, barberId, (entry) => {
    const next: JsonObject = { ...entry, activo: active };
    if ('active' in next) next.active = active;
    return next;
  });
}

/**
 * Quita el vínculo local del calendario de un barbero sin borrar nada en Google.
 * Si el `calendarId` raíz del negocio apuntaba a ese mismo calendario, lo
 * reasigna al primer barbero activo que conserve calendario (o lo deja vacío).
 */
export function withBarberCalendarUnlinked(config: JsonObject, barberId: string): JsonObject {
  let removedCalendarId = '';
  const updated = mapBarber(config, barberId, (entry) => {
    removedCalendarId = readString(entry, 'calendarId', 'googleCalendarId') ?? '';
    const next: JsonObject = { ...entry };
    delete next.calendarId;
    delete next.googleCalendarId;
    delete next.calendarUrl;
    return next;
  });

  const rootCalId = readString(updated, 'calendarId') ?? '';
  if (!rootCalId || rootCalId === 'pending-calendar' || (removedCalendarId && rootCalId === removedCalendarId)) {
    const remainingBarbers = readBarberEntries(updated);
    const fallbackCal = remainingBarbers
      .filter((b) => readBoolean(b, true, 'activo', 'active'))
      .map((b) => readString(b, 'calendarId', 'googleCalendarId'))
      .find((cal): cal is string => Boolean(cal && cal !== 'pending-calendar'));
    updated.calendarId = fallbackCal ?? '';
  }

  return updated;
}

const HTTPS_URL = /^https:\/\/\S+$/;

/** Construye un enlace seguro para abrir un calendario en el navegador del sistema. */
export function calendarLink(target: { calendarId?: string; calendarUrl?: string }): string | undefined {
  if (target.calendarUrl && HTTPS_URL.test(target.calendarUrl)) return target.calendarUrl;
  if (target.calendarId && target.calendarId.trim()) {
    return `https://calendar.google.com/calendar/u/0/r?cid=${encodeURIComponent(target.calendarId.trim())}`;
  }
  return undefined;
}

export function createEmptyWeeklyHours(defaultWeekdays = false): WeeklyHoursDraft {
  const out: WeeklyHoursDraft = {
    monday: [],
    tuesday: [],
    wednesday: [],
    thursday: [],
    friday: [],
    saturday: [],
    sunday: [],
  };
  if (defaultWeekdays) {
    const workDays: WeekdayKey[] = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    for (const day of workDays) {
      out[day] = [{ uid: createDraftUid('int'), opensAt: '09:00', closesAt: '19:00' }];
    }
  }
  return out;
}

export function parseWeeklyHoursDraft(rawHours: unknown, defaultIfMissing = false): WeeklyHoursDraft {
  if (!isObject(rawHours)) {
    return createEmptyWeeklyHours(defaultIfMissing);
  }
  const out = createEmptyWeeklyHours(false);
  for (const day of WEEKDAYS) {
    const rawDay = rawHours[day.key];
    if (!Array.isArray(rawDay)) continue;
    out[day.key] = rawDay.filter(isObject).map((interval) => ({
      uid: createDraftUid('int'),
      opensAt: readString(interval, 'abreA', 'opensAt') ?? '',
      closesAt: readString(interval, 'cierraA', 'closesAt') ?? '',
    }));
  }
  return out;
}

export function serializeWeeklyHoursDraft(
  hours: WeeklyHoursDraft,
): Partial<Record<WeekdayKey, Array<{ abreA: string; cierraA: string }>>> {
  const out: Partial<Record<WeekdayKey, Array<{ abreA: string; cierraA: string }>>> = {};
  for (const day of WEEKDAYS) {
    const valid = hours[day.key]
      .map((interval) => ({ abreA: interval.opensAt.trim(), cierraA: interval.closesAt.trim() }))
      .filter((interval) => interval.abreA !== '' || interval.cierraA !== '');
    if (valid.length > 0) {
      out[day.key] = valid;
    }
  }
  return out;
}

export function createEmptyServiceDraft(): ServiceDraft {
  return {
    uid: createDraftUid('srv'),
    id: '',
    name: '',
    durationMinutes: 30,
    price: 0,
    active: true,
  };
}

export function createEmptyBarberDraft(): BarberDraft {
  return {
    uid: createDraftUid('brb'),
    id: '',
    name: '',
    active: true,
    calendarId: '',
    email: '',
    serviceIds: [],
    hasCustomHours: false,
    customHours: createEmptyWeeklyHours(true),
  };
}

function readStaffLabelDraft(config: JsonObject): { singular: string; plural: string } {
  const raw = config.etiquetaProfesional ?? config.staffLabel;
  if (!isObject(raw)) return { singular: '', plural: '' };
  return {
    singular: readString(raw, 'singular') ?? '',
    plural: readString(raw, 'plural') ?? '',
  };
}

export function configToFormDraft(config: JsonObject | undefined): BusinessFormDraft {
  const systemTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Bogota';
  if (!config) {
    return {
      name: '',
      businessId: '',
      timeZone: systemTz,
      whatsappNumber: '',
      calendarId: '',
      businessType: 'barberia',
      staffLabelSingular: '',
      staffLabelPlural: '',
      services: [createEmptyServiceDraft()],
      businessHours: createEmptyWeeklyHours(true),
      barbers: [],
    };
  }

  const rawServices = readObjectArray(config, 'servicios', 'services');
  const services: ServiceDraft[] =
    rawServices.length > 0
      ? rawServices.map((srv) => {
          const existingId = readString(srv, 'id');
          return {
            uid: createDraftUid('srv'),
            originalId: existingId,
            id: existingId ?? '',
            name: readString(srv, 'nombre', 'name') ?? '',
            durationMinutes: readNumber(srv, 30, 'duracionMinutos', 'durationMinutes'),
            price: readNumber(srv, 0, 'precio', 'price'),
            active: readBoolean(srv, true, 'activo', 'active'),
          };
        })
      : [createEmptyServiceDraft()];

  const rawBarbers = readBarberEntries(config);
  const barbers: BarberDraft[] = rawBarbers.map((brb) => {
    const existingId = readString(brb, 'id');
    const rawCustomHours = brb.horariosAtencion ?? brb.businessHours;
    const hasCustomHours = isObject(rawCustomHours) && Object.keys(rawCustomHours).length > 0;
    return {
      uid: createDraftUid('brb'),
      originalId: existingId,
      id: existingId ?? '',
      name: readString(brb, 'nombre', 'name') ?? '',
      active: readBoolean(brb, true, 'activo', 'active'),
      calendarId: readString(brb, 'calendarId', 'googleCalendarId') ?? '',
      email: readString(brb, 'email', 'shareEmail') ?? '',
      serviceIds: readStringArray(brb, 'serviceIds'),
      hasCustomHours,
      customHours: hasCustomHours ? parseWeeklyHoursDraft(rawCustomHours, false) : createEmptyWeeklyHours(true),
    };
  });

  const staffLabel = readStaffLabelDraft(config);
  return {
    name: readString(config, 'nombre', 'name') ?? '',
    businessId: readString(config, 'businessId', 'id') ?? '',
    timeZone: readString(config, 'zonaHoraria', 'timeZone') ?? systemTz,
    whatsappNumber: readString(config, 'whatsappNumero', 'whatsappNumber') ?? '',
    calendarId: readString(config, 'calendarId') ?? '',
    businessType: normalizeUiBusinessType(readString(config, 'tipoNegocio', 'businessType')),
    staffLabelSingular: staffLabel.singular,
    staffLabelPlural: staffLabel.plural,
    services,
    businessHours: parseWeeklyHoursDraft(config.horariosAtencion ?? config.businessHours, false),
    barbers,
  };
}

/**
 * Reconstruye el objeto `negocio.json` listo para validar/guardar en main,
 * preservando campos no editables y metadatos por `originalId` (nunca por índice).
 */
export function formDraftToConfig(draft: BusinessFormDraft, originalRaw: JsonObject | undefined): JsonObject {
  const name = draft.name.trim();
  const businessId = draft.businessId.trim() || slugify(name, 'negocio');

  const existingServicesById = new Map<string, JsonObject>();
  const existingBarbersById = new Map<string, JsonObject>();

  if (originalRaw) {
    for (const srv of readObjectArray(originalRaw, 'servicios', 'services')) {
      const id = readString(srv, 'id');
      if (id) existingServicesById.set(id, srv);
    }
    for (const brb of readBarberEntries(originalRaw)) {
      const id = readString(brb, 'id');
      if (id) existingBarbersById.set(id, brb);
    }
  }

  const usedServiceIds = new Set<string>();
  const servicios: JsonObject[] = draft.services
    .filter((srv) => srv.name.trim() !== '' || (srv.originalId ?? '').trim() !== '')
    .map((srv, idx) => {
      const preserved = srv.originalId ? existingServicesById.get(srv.originalId) : undefined;
      const baseId = srv.id.trim() || srv.originalId || slugify(srv.name, `servicio-${idx + 1}`);
      const id = allocateUniqueId(baseId, usedServiceIds);
      const next: JsonObject = {
        ...(preserved ?? {}),
        id,
        nombre: srv.name.trim(),
        duracionMinutos: Number(srv.durationMinutes),
        precio: Number(srv.price),
        activo: srv.active,
        businessId,
      };
      delete next.name;
      delete next.durationMinutes;
      delete next.price;
      delete next.active;
      return next;
    });

  const validServiceIdSet = new Set(
    servicios.map((srv) => (typeof srv.id === 'string' ? srv.id : '')).filter(Boolean),
  );

  const usedBarberIds = new Set<string>();
  const barberos: JsonObject[] = draft.barbers
    .filter((brb) => brb.name.trim() !== '' || brb.id.trim() !== '' || (brb.originalId ?? '').trim() !== '')
    .map((brb, idx) => {
      const preserved = brb.originalId ? existingBarbersById.get(brb.originalId) : undefined;
      const baseId = brb.id.trim() || brb.originalId || slugify(brb.name, `barbero-${idx + 1}`);
      const id = allocateUniqueId(baseId, usedBarberIds);

      const next: JsonObject = {
        ...(preserved ?? {}),
        id,
        nombre: brb.name.trim(),
        activo: brb.active,
      };
      delete next.name;
      delete next.active;
      delete next.googleCalendarId;
      delete next.shareEmail;
      delete next.businessHours;

      const calId = brb.calendarId.trim();
      if (calId) {
        next.calendarId = calId;
        if (preserved && readString(preserved, 'calendarId', 'googleCalendarId') !== calId) {
          delete next.calendarUrl;
        }
      } else {
        delete next.calendarId;
        delete next.calendarUrl;
      }

      const email = brb.email.trim();
      if (email) next.email = email;
      else delete next.email;

      const filteredServiceIds = brb.serviceIds.filter((sid) =>
        validServiceIdSet.size > 0 ? validServiceIdSet.has(sid) : Boolean(sid),
      );
      if (filteredServiceIds.length > 0) next.serviceIds = filteredServiceIds;
      else delete next.serviceIds;

      if (brb.hasCustomHours) {
        const serializedHours = serializeWeeklyHoursDraft(brb.customHours);
        if (Object.keys(serializedHours).length > 0) {
          next.horariosAtencion = serializedHours;
        } else {
          delete next.horariosAtencion;
        }
      } else {
        delete next.horariosAtencion;
      }

      return next;
    });

  const horariosAtencion = serializeWeeklyHoursDraft(draft.businessHours);

  const businessType = normalizeUiBusinessType(draft.businessType);
  const staffSingular = draft.staffLabelSingular.trim();
  const staffPlural = draft.staffLabelPlural.trim();

  const out: JsonObject = {
    ...(originalRaw ?? {}),
    businessId,
    nombre: name,
    zonaHoraria: draft.timeZone.trim(),
    whatsappNumero: draft.whatsappNumber.trim(),
    calendarId: draft.calendarId.trim(),
    tipoNegocio: businessType,
    servicios,
    horariosAtencion,
  };

  delete out.name;
  delete out.timeZone;
  delete out.whatsappNumber;
  delete out.services;
  delete out.businessHours;
  delete out.barbers;
  delete out.businessType;
  delete out.staffLabel;

  if (staffSingular && staffPlural) {
    out.etiquetaProfesional = { singular: staffSingular, plural: staffPlural };
  } else {
    delete out.etiquetaProfesional;
  }

  if (barberos.length > 0) {
    out.barberos = barberos;
    if (!out.calendarId) {
      const firstActiveWithCal = barberos.find(
        (brb) => brb.activo === true && typeof brb.calendarId === 'string' && brb.calendarId.trim() !== '',
      );
      if (firstActiveWithCal && typeof firstActiveWithCal.calendarId === 'string') {
        out.calendarId = firstActiveWithCal.calendarId;
      }
    }
  } else {
    delete out.barberos;
  }

  return out;
}
