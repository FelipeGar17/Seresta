import { createHash } from 'node:crypto';
import { google } from 'googleapis';
import type { calendar_v3 } from 'googleapis';
import type { ConfiguracionNegocio, Reservation } from '../../../../../packages/core/src/types.js';
import type { ExistingAppointment } from '../../../../../packages/core/src/booking/appointment-schedule.js';
import type { ReservationCalendar } from '../../../../../packages/core/src/reservations/reservation-calendar.js';
import { combineDateAndTime } from '../../../../../packages/core/src/time/business-time.js';
import {
  createAuthenticatedGoogleCalendarClient,
  resolveGoogleCalendarAuthPaths,
  type GoogleCalendarAuthPaths,
  type GoogleCalendarAuthClientOptions,
} from './google-calendar-auth.js';

export interface CalendarBusyInterval {
  start: string;
  end: string;
}

export interface CalendarEvent {
  id?: string;
  extendedProperties?: { private?: Record<string, string> };
}

export interface CalendarEventInput {
  id: string;
  summary: string;
  description: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  extendedProperties: { private: Record<string, string> };
}

export interface GoogleCalendarListItem {
  id: string;
  summary: string;
  primary: boolean;
  accessRole?: string;
  timeZone?: string;
}

export interface CalendarListEntryInput {
  id?: string | null;
  summary?: string | null;
  primary?: boolean | null;
  deleted?: boolean | null;
  accessRole?: string | null;
  timeZone?: string | null;
}

/**
 * Normaliza la lista de Google y descarta entradas en papelera o de solo lectura
 * (p. ej. festivos o cumpleaños), donde Seresta no podría crear ni borrar citas.
 */
export function toCalendarListItems(
  entries: readonly CalendarListEntryInput[] | null | undefined,
): GoogleCalendarListItem[] {
  const items: GoogleCalendarListItem[] = [];
  for (const entry of entries ?? []) {
    if (!entry.id || entry.deleted === true) continue;
    if (entry.accessRole === 'reader' || entry.accessRole === 'freeBusyReader') continue;
    items.push({
      id: entry.id,
      summary: entry.summary ?? entry.id,
      primary: entry.primary === true,
      ...(entry.accessRole ? { accessRole: entry.accessRole } : {}),
      ...(entry.timeZone ? { timeZone: entry.timeZone } : {}),
    });
  }
  return items;
}

export interface GoogleCalendarApi {
  listBusy(
    calendarId: string,
    from: Date,
    to: Date,
    timeZone: string,
    excludeEventId?: string,
  ): Promise<CalendarBusyInterval[]>;
  getEvent(calendarId: string, eventId: string): Promise<CalendarEvent | null>;
  insertEvent(
    calendarId: string,
    event: CalendarEventInput,
  ): Promise<CalendarEvent>;
  deleteEvent(calendarId: string, eventId: string): Promise<void>;
  createSecondaryCalendar?(summary: string, timeZone: string): Promise<{ id: string }>;
  setCalendarAcl?(calendarId: string, email: string, role: 'reader' | 'writer'): Promise<void>;
  listCalendars?(): Promise<GoogleCalendarListItem[]>;
  getCalendarMetadata?(calendarId: string): Promise<GoogleCalendarListItem | null>;
  renameCalendar?(calendarId: string, summary: string): Promise<void>;
  deleteCalendar?(calendarId: string): Promise<void>;
}

export function getGoogleCalendarWebUrl(calendarId: string): string {
  return `https://calendar.google.com/calendar/u/0/r?cid=${encodeURIComponent(calendarId)}`;
}

export interface EnsureBarberCalendarsResult {
  updated: boolean;
  config: Record<string, unknown>;
  created: Array<{ barberId: string; calendarId: string }>;
  errors: Array<{ barberId: string; message: string }>;
}

export async function ensureBarberCalendarsInConfig(
  connector: GoogleCalendarConnector,
  config: unknown,
): Promise<EnsureBarberCalendarsResult> {
  const baseConfig: Record<string, unknown> = isConfigRecord(config) ? config : {};
  const barbers = Array.isArray(baseConfig.barberos)
    ? baseConfig.barberos.filter(isConfigRecord)
    : [];
  if (barbers.length === 0) {
    return { updated: false, config: baseConfig, created: [], errors: [] };
  }

  const created: Array<{ barberId: string; calendarId: string }> = [];
  const errors: Array<{ barberId: string; message: string }> = [];
  const timeZone = readConfigString(baseConfig, 'zonaHoraria', 'timezone') || 'UTC';
  const businessName = readConfigString(baseConfig, 'nombre', 'name') || 'Negocio';

  let updated = false;
  const nextBarbers: Array<Record<string, unknown>> = [];
  for (const barber of barbers) {
    const next: Record<string, unknown> = { ...barber };
    const rawCalId = readConfigString(next, 'calendarId', 'googleCalendarId');
    const calendarId = rawCalId === 'pending-calendar' ? '' : rawCalId;
    if (!calendarId) {
      const barberName = readConfigString(next, 'nombre', 'name', 'id') || 'Barbero';
      const barberKey = readConfigString(next, 'id') || barberName;
      try {
        const createdCal = await connector.createSecondaryCalendar(`${businessName} - ${barberName}`, timeZone);
        next.calendarId = createdCal.id;
        next.calendarUrl = getGoogleCalendarWebUrl(createdCal.id);
        const shareEmail = readConfigString(next, 'email', 'shareEmail');
        if (shareEmail) {
          try {
            await connector.setCalendarAcl(createdCal.id, shareEmail, 'writer');
          } catch (error) {
            // Compartir es mejor esfuerzo; el calendario ya fue creado.
            const detail = error instanceof Error ? error.message : String(error);
            errors.push({ barberId: barberKey, message: `Calendario creado pero no se pudo compartir: ${detail}` });
          }
        }
        created.push({ barberId: barberKey, calendarId: createdCal.id });
        updated = true;
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        errors.push({ barberId: barberKey, message: detail });
      }
    } else if (!readConfigString(next, 'calendarUrl')) {
      next.calendarUrl = getGoogleCalendarWebUrl(calendarId);
      updated = true;
    }
    nextBarbers.push(next);
  }

  const nextConfig: Record<string, unknown> = { ...baseConfig, barberos: nextBarbers };
  const firstActive = nextBarbers.find(
    (b) => (b.activo ?? b.active ?? true) !== false && readConfigString(b, 'calendarId', 'googleCalendarId'),
  );
  const mainCal = readConfigString(nextConfig, 'calendarId', 'googleCalendarId');
  if ((!mainCal || mainCal === 'pending-calendar') && firstActive) {
    nextConfig.calendarId = readConfigString(firstActive, 'calendarId', 'googleCalendarId');
    updated = true;
  }

  return { updated, config: nextConfig, created, errors };
}

export type CalendarCheckState = 'ok' | 'missing' | 'forbidden' | 'error' | 'unlinked';

export interface CalendarCheckItem {
  barberId: string;
  barberName: string;
  calendarId: string;
  state: CalendarCheckState;
  message?: string;
}

export interface CalendarListEntryLike {
  id: string;
  deleted?: boolean;
}

/** Lector mínimo de calendarios (permite usar dobles en pruebas). */
export interface CalendarMetadataReader {
  getCalendarMetadata(calendarId: string): Promise<unknown | null>;
  listCalendars?(): Promise<CalendarListEntryLike[]>;
}

export interface BarberCalendarEntry {
  barberId: string;
  barberName: string;
  calendarId: string;
}

function isConfigRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readConfigString(source: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/** Barberos activos; `calendarId` queda vacío si aún no tienen calendario. */
export function listActiveBarbers(config: unknown): BarberCalendarEntry[] {
  if (!isConfigRecord(config)) return [];
  // Acepta la configuración en disco (`barberos`) y la normalizada del runtime
  // (`barbers`) para reutilizar la comprobación al iniciar.
  const raw = Array.isArray(config.barberos)
    ? config.barberos
    : Array.isArray(config.barbers)
      ? config.barbers
      : [];
  const entries: BarberCalendarEntry[] = [];
  for (const item of raw) {
    if (!isConfigRecord(item)) continue;
    const active = item.activo ?? item.active;
    if (active === false) continue;
    const barberId = readConfigString(item, 'id');
    if (!barberId) continue;
    const rawCalendarId = readConfigString(item, 'calendarId', 'googleCalendarId');
    entries.push({
      barberId,
      barberName: readConfigString(item, 'nombre', 'name') || barberId,
      calendarId: rawCalendarId === 'pending-calendar' ? '' : rawCalendarId,
    });
  }
  return entries;
}

/** Barberos activos que ya tienen un calendario vinculado en la configuración. */
export function listActiveBarberCalendars(config: unknown): BarberCalendarEntry[] {
  return listActiveBarbers(config).filter((barber) => barber.calendarId !== '');
}

/**
 * Comprueba en Google cada calendario de barbero para guiar al dueño cuando uno
 * fue eliminado, desapareció de su lista o perdió permisos. No modifica la
 * configuración.
 */
export async function checkBarberCalendars(
  reader: CalendarMetadataReader,
  config: unknown,
): Promise<CalendarCheckItem[]> {
  const barbers = listActiveBarbers(config);
  if (barbers.length === 0) return [];

  // La lista de calendarios de la cuenta detecta entradas eliminadas que Google
  // todavía puede resolver por ID (por ejemplo, en la papelera o en caché).
  let available: Set<string> | undefined;
  if (reader.listCalendars) {
    try {
      available = new Set(
        (await reader.listCalendars())
          .filter((item) => item.deleted !== true)
          .map((item) => item.id),
      );
    } catch {
      // Sin lista, la comprobación por metadatos sigue siendo válida.
      available = undefined;
    }
  }

  const items: CalendarCheckItem[] = [];
  for (const barber of barbers) {
    if (!barber.calendarId) {
      items.push({
        ...barber,
        state: 'unlinked',
        message: 'Este barbero no tiene un calendario vinculado. Crea uno nuevo o vincula uno existente.',
      });
      continue;
    }
    try {
      const metadata = await reader.getCalendarMetadata(barber.calendarId);
      if (!metadata) {
        items.push({
          ...barber,
          state: 'missing',
          message: 'Google ya no encuentra este calendario; puede haber sido eliminado.',
        });
      } else if (available && !available.has(barber.calendarId)) {
        items.push({
          ...barber,
          state: 'missing',
          message:
            'Este calendario ya no aparece en tu lista de Google Calendar; puede haber sido eliminado o retirado de la cuenta.',
        });
      } else {
        items.push({ ...barber, state: 'ok' });
      }
    } catch (error) {
      if (error instanceof CalendarAccessError) {
        items.push({
          ...barber,
          state: error.status === 404 ? 'missing' : 'forbidden',
          message: error.message,
        });
      } else {
        const detail = error instanceof Error ? error.message : String(error);
        items.push({ ...barber, state: 'error', message: detail });
      }
    }
  }
  return items;
}

export interface BarberCalendarWriter {
  createSecondaryCalendar(summary: string, timeZone: string): Promise<{ id: string }>;
  setCalendarAcl(calendarId: string, email: string, role?: 'reader' | 'writer'): Promise<void>;
}

export interface CreateBarberCalendarResult {
  updated: boolean;
  config: unknown;
  calendarId: string;
  calendarUrl: string;
  shared: boolean;
  shareError?: string;
}

/**
 * Crea en Google un calendario nuevo para un barbero (decisión explícita del
 * dueño cuando el anterior desapareció) y devuelve la configuración actualizada.
 */
export async function createBarberCalendarInConfig(
  writer: BarberCalendarWriter,
  config: unknown,
  barberId: string,
): Promise<CreateBarberCalendarResult> {
  if (!isConfigRecord(config) || !Array.isArray(config.barberos)) {
    throw new Error('No hay configuración de barberos para actualizar.');
  }
  const index = config.barberos.findIndex(
    (item) => isConfigRecord(item) && readConfigString(item, 'id') === barberId,
  );
  if (index < 0) throw new Error(`No se encontró el barbero "${barberId}".`);
  const barber = config.barberos[index] as Record<string, unknown>;
  const barberName = readConfigString(barber, 'nombre', 'name') || barberId;
  const businessName = readConfigString(config, 'nombre', 'name') || 'Negocio';
  const timeZone = readConfigString(config, 'zonaHoraria', 'timezone') || 'UTC';

  const created = await writer.createSecondaryCalendar(
    `${businessName} - ${barberName}`,
    timeZone,
  );
  const shareEmail = readConfigString(barber, 'email', 'shareEmail');
  let shared = false;
  let shareError: string | undefined;
  if (shareEmail) {
    try {
      await writer.setCalendarAcl(created.id, shareEmail, 'writer');
      shared = true;
    } catch (error) {
      shareError = error instanceof Error ? error.message : String(error);
    }
  }

  const previousBarberCalId = readConfigString(barber, 'calendarId', 'googleCalendarId');
  const nextBarbers = [...config.barberos];
  nextBarbers[index] = {
    ...barber,
    calendarId: created.id,
    calendarUrl: getGoogleCalendarWebUrl(created.id),
  };
  const nextConfig: Record<string, unknown> = { ...config, barberos: nextBarbers };
  const rootCalId = readConfigString(config, 'calendarId', 'googleCalendarId');
  if (!rootCalId || rootCalId === 'pending-calendar' || (previousBarberCalId && rootCalId === previousBarberCalId)) {
    nextConfig.calendarId = created.id;
  }

  return {
    updated: true,
    config: nextConfig,
    calendarId: created.id,
    calendarUrl: getGoogleCalendarWebUrl(created.id),
    shared,
    ...(shareError ? { shareError } : {}),
  };
}

const getHttpStatus = (error: unknown): number | undefined => {
  if (typeof error !== 'object' || error === null) return undefined;
  if ('status' in error && typeof error.status === 'number') return error.status;
  if ('code' in error) {
    if (typeof error.code === 'number') return error.code;
    if (typeof error.code === 'string' && /^\d{3}$/.test(error.code)) {
      return Number(error.code);
    }
  }
  if ('response' in error && typeof error.response === 'object') {
    const response = error.response;
    if (
      response !== null &&
      'status' in response &&
      typeof response.status === 'number'
    ) {
      return response.status;
    }
  }
  return undefined;
};

const getGoogleErrorReason = (error: unknown): string | undefined => {
  if (!isConfigRecord(error)) return undefined;
  const response = isConfigRecord(error.response) ? error.response : undefined;
  const data = response && isConfigRecord(response.data) ? response.data : undefined;
  const apiError = data && isConfigRecord(data.error) ? data.error : undefined;
  const rawErrors = Array.isArray(error.errors)
    ? error.errors
    : apiError && Array.isArray(apiError.errors)
      ? apiError.errors
      : undefined;
  if (rawErrors && isConfigRecord(rawErrors[0]) && typeof rawErrors[0].reason === 'string') {
    return rawErrors[0].reason;
  }
  if (typeof error.message === 'string') return error.message;
  if (apiError && typeof apiError.message === 'string') return apiError.message;
  return undefined;
};

export class CalendarAccessError extends Error {
  constructor(
    message: string,
    public readonly calendarId: string,
    public readonly status?: number,
    public readonly reason?: string,
  ) {
    super(message);
    this.name = 'CalendarAccessError';
  }
}

function isNotFoundStatus(status: number | undefined): boolean {
  return status === 404 || status === 410;
}

function isCalendarNotFound(error: unknown): boolean {
  const status = getHttpStatus(error);
  if (!isNotFoundStatus(status)) return false;
  const reason = (getGoogleErrorReason(error) ?? '').toLowerCase();
  if (!reason) return true;
  // 404/410 sobre un recurso de calendario indica que ya no existe o fue eliminado.
  return (
    reason.includes('notfound') ||
    reason.includes('not found') ||
    reason.includes('deleted') ||
    reason.includes('gone') ||
    reason.includes('calendar')
  );
}

function wrapCalendarAccessError(error: unknown, calendarId: string, action: string): never {
  const status = getHttpStatus(error);
  const reason = getGoogleErrorReason(error);
  if (isCalendarNotFound(error)) {
    throw new CalendarAccessError(
      `No se encontró el calendario configurado (${calendarId}) al ${action}. Puede haber sido eliminado; crea o vincula un calendario nuevo.`,
      calendarId,
      status,
      reason,
    );
  }
  if (status === 403) {
    throw new CalendarAccessError(
      `Sin acceso al calendario (${calendarId}) al ${action}. Verifica permisos o reautoriza Google Calendar (npm run calendar:auth).`,
      calendarId,
      status,
      reason,
    );
  }
  if (status === 401) {
    throw new CalendarAccessError(
      `Autorización inválida o expirada al ${action} en el calendario (${calendarId}). Reautoriza Google Calendar (npm run calendar:auth).`,
      calendarId,
      status,
      reason,
    );
  }
  throw error instanceof Error ? error : new Error(String(error));
}

const toCalendarEvent = (event: calendar_v3.Schema$Event): CalendarEvent => ({
  ...(event.id ? { id: event.id } : {}),
  ...(event.extendedProperties?.private
    ? { extendedProperties: { private: event.extendedProperties.private } }
    : {}),
});

const createGoogleCalendarApi = async (
  authOptions: GoogleCalendarAuthPaths | GoogleCalendarAuthClientOptions = resolveGoogleCalendarAuthPaths(),
): Promise<GoogleCalendarApi> => {
  const auth = await createAuthenticatedGoogleCalendarClient(authOptions);
  const calendar = google.calendar({ version: 'v3', auth });

  return {
    async listBusy(calendarId, from, to, timeZone, excludeEventId) {
      const intervals: CalendarBusyInterval[] = [];
      let pageToken: string | undefined;

      try {
      do {
        const response = await calendar.events.list({
          calendarId,
          timeMin: from.toISOString(),
          timeMax: to.toISOString(),
          singleEvents: true,
          orderBy: 'startTime',
          showDeleted: false,
          maxResults: 2500,
          ...(pageToken ? { pageToken } : {}),
        });

        for (const event of response.data.items ?? []) {
          if (
            event.id === excludeEventId ||
            event.status === 'cancelled' ||
            event.transparency === 'transparent'
          ) {
            continue;
          }

          const toIso = (
            value: calendar_v3.Schema$EventDateTime | undefined | null,
          ): string => {
            if (value?.dateTime) return new Date(value.dateTime).toISOString();
            if (value?.date) {
              const date = new Date(`${value.date}T00:00:00.000Z`);
              const midnight = combineDateAndTime(date, '00:00', timeZone);
              if (midnight) return midnight.toISOString();
            }
            throw new Error(
              `Google Calendar devolvió el evento "${event.id ?? '(sin id)'}" sin inicio o fin válido.`,
            );
          };

          intervals.push({
            start: toIso(event.start),
            end: toIso(event.end),
          });
        }

        pageToken = response.data.nextPageToken ?? undefined;
      } while (pageToken);

      return intervals;
      } catch (error) {
        // events.list sobre calendario inexistente o eliminado devuelve 404/410
        const status = getHttpStatus(error);
        if (isNotFoundStatus(status) || status === 403 || status === 401) {
          wrapCalendarAccessError(error, calendarId, 'consultar disponibilidad');
        }
        throw error;
      }
    },
    async getEvent(calendarId, eventId) {
      try {
        const response = await calendar.events.get({ calendarId, eventId });
        return toCalendarEvent(response.data);
      } catch (error) {
        if (isNotFoundStatus(getHttpStatus(error))) return null;
        throw error;
      }
    },
    async insertEvent(calendarId, event) {
      try {
        const response = await calendar.events.insert({
          calendarId,
          requestBody: event,
        });
        return toCalendarEvent(response.data);
      } catch (error) {
        const status = getHttpStatus(error);
        if (isNotFoundStatus(status) || status === 403 || status === 401) {
          wrapCalendarAccessError(error, calendarId, 'crear el evento de la cita');
        }
        throw error;
      }
    },
    async deleteEvent(calendarId, eventId) {
      try {
        await calendar.events.delete({ calendarId, eventId });
      } catch (error) {
        const status = getHttpStatus(error);
        if (isNotFoundStatus(status)) {
          // Evento inexistente: idempotente. Si fuera el calendario, getHttpStatus
          // también es 404/410; tratamos como éxito para no bloquear cancelaciones.
          return;
        }
        if (status === 403 || status === 401) {
          wrapCalendarAccessError(error, calendarId, 'eliminar el evento de la cita');
        }
        throw error;
      }
    },
    async createSecondaryCalendar(summary, timeZone) {
      const response = await calendar.calendars.insert({
        requestBody: { summary, timeZone },
      });
      const id = response.data.id;
      if (typeof id !== 'string' || id.trim() === '') {
        throw new Error('Google Calendar no devolvió un ID para el calendario creado.');
      }
      return { id };
    },
    async setCalendarAcl(calendarId, email, role) {
      await calendar.acl.insert({
        calendarId,
        requestBody: {
          role,
          scope: { type: 'user', value: email },
        },
      });
    },
    async listCalendars() {
      const candidates: GoogleCalendarListItem[] = [];
      let pageToken: string | undefined;
      do {
        const response = await calendar.calendarList.list({
          maxResults: 250,
          // Incluye entradas en papelera para descartarlas explícitamente.
          showDeleted: true,
          // Incluye calendarios ocultos: siguen siendo válidos si existen y son editables.
          showHidden: true,
          ...(pageToken ? { pageToken } : {}),
        });
        candidates.push(...toCalendarListItems(response.data.items));
        pageToken = response.data.nextPageToken ?? undefined;
      } while (pageToken);

      // Google puede conservar temporalmente en `calendarList.list` un calendario
      // secundario recién eliminado cuyo recurso `calendars.get` ya responde 404/410.
      const toProbe = candidates.filter((item) => !item.primary).slice(0, 25);
      if (toProbe.length === 0) return candidates;

      const deadIds = new Set<string>();
      await Promise.all(
        toProbe.map(async (item) => {
          try {
            const meta = await calendar.calendars.get({ calendarId: item.id });
            const raw = meta.data as calendar_v3.Schema$Calendar & { deleted?: boolean | null };
            if (raw.deleted === true) {
              deadIds.add(item.id);
            }
          } catch (error) {
            const status = getHttpStatus(error);
            if (isNotFoundStatus(status) || status === 403) {
              deadIds.add(item.id);
            }
          }
        }),
      );

      return deadIds.size === 0
        ? candidates
        : candidates.filter((item) => !deadIds.has(item.id));
    },
    async getCalendarMetadata(calendarId) {
      try {
        const response = await calendar.calendars.get({ calendarId });
        const rawCal = response.data as calendar_v3.Schema$Calendar & { deleted?: boolean | null };
        if (rawCal.deleted === true) return null;

        // Comprobar también la entrada en la lista personal de la cuenta: si el
        // dueño eliminó o retiró el calendario en Google Calendar Web, `calendarList.get`
        // responde 404 o `deleted: true` aunque `calendars.get` aún esté en caché.
        let primary = false;
        let accessRole: string | undefined;
        try {
          const listEntry = await calendar.calendarList.get({ calendarId });
          if (listEntry.data.deleted === true) return null;
          primary = listEntry.data.primary === true;
          accessRole = listEntry.data.accessRole ?? undefined;
        } catch (listError) {
          if (isNotFoundStatus(getHttpStatus(listError))) return null;
          // Si falla por otra causa transitoria, conservamos el resultado de `calendars.get`.
        }

        const id = response.data.id ?? calendarId;
        return {
          id,
          summary: response.data.summary ?? id,
          primary,
          ...(accessRole ? { accessRole } : {}),
          ...(response.data.timeZone ? { timeZone: response.data.timeZone } : {}),
        };
      } catch (error) {
        const status = getHttpStatus(error);
        if (isNotFoundStatus(status)) return null;
        if (status === 403 || status === 401) {
          wrapCalendarAccessError(error, calendarId, 'consultar el calendario');
        }
        throw error;
      }
    },
    async renameCalendar(calendarId, summary) {
      try {
        await calendar.calendars.patch({
          calendarId,
          requestBody: { summary },
        });
      } catch (error) {
        const status = getHttpStatus(error);
        if (isNotFoundStatus(status) || status === 403 || status === 401) {
          wrapCalendarAccessError(error, calendarId, 'renombrar el calendario');
        }
        throw error;
      }
    },
    async deleteCalendar(calendarId) {
      try {
        await calendar.calendars.delete({ calendarId });
      } catch (error) {
        const status = getHttpStatus(error);
        if (isNotFoundStatus(status)) return; // idempotente
        if (status === 403 || status === 401) {
          wrapCalendarAccessError(error, calendarId, 'eliminar el calendario');
        }
        throw error;
      }
    },
  };
};

export const createGoogleCalendarEventId = (
  reservationId: string,
): string => `appt${createHash('sha256').update(reservationId).digest('hex')}`;

export class GoogleCalendarConnector implements ReservationCalendar {
  constructor(private readonly api: GoogleCalendarApi) {}

  static async create(
    authOptions: GoogleCalendarAuthPaths | GoogleCalendarAuthClientOptions = resolveGoogleCalendarAuthPaths(),
  ): Promise<GoogleCalendarConnector> {
    return new GoogleCalendarConnector(await createGoogleCalendarApi(authOptions));
  }

  async listCalendars(): Promise<GoogleCalendarListItem[]> {
    if (!this.api.listCalendars) throw new Error('La API de Calendar no soporta listar calendarios.');
    return this.api.listCalendars();
  }

  async getCalendarMetadata(calendarId: string): Promise<GoogleCalendarListItem | null> {
    if (!this.api.getCalendarMetadata) throw new Error('La API de Calendar no soporta consultar calendarios.');
    return this.api.getCalendarMetadata(calendarId);
  }

  async renameCalendar(calendarId: string, summary: string): Promise<void> {
    if (!this.api.renameCalendar) throw new Error('La API de Calendar no soporta renombrar calendarios.');
    const clean = summary.trim();
    if (!clean) throw new Error('El nombre del calendario no puede estar vacío.');
    await this.api.renameCalendar(calendarId, clean);
  }

  async deleteCalendar(calendarId: string): Promise<void> {
    if (!this.api.deleteCalendar) throw new Error('La API de Calendar no soporta eliminar calendarios.');
    await this.api.deleteCalendar(calendarId);
  }

  async listBusyAppointments(
    business: ConfiguracionNegocio,
    from: Date,
    to: Date,
    excludeReservationId?: string,
  ): Promise<ExistingAppointment[]> {
    if (
      Number.isNaN(from.getTime()) ||
      Number.isNaN(to.getTime()) ||
      from >= to
    ) {
      throw new Error('El intervalo para consultar Calendar no es válido.');
    }

    const intervals = await this.api.listBusy(
      business.googleCalendarId,
      from,
      to,
      business.timezone,
      excludeReservationId
        ? createGoogleCalendarEventId(excludeReservationId)
        : undefined,
    );

    return intervals.map(({ start, end }) => {
      const startsAt = new Date(start);
      const endsAt = new Date(end);
      if (
        Number.isNaN(startsAt.getTime()) ||
        Number.isNaN(endsAt.getTime()) ||
        startsAt >= endsAt
      ) {
        throw new Error('Google Calendar devolvió un intervalo inválido.');
      }

      return {
        startsAt,
        endsAt,
        durationMinutes: (endsAt.getTime() - startsAt.getTime()) / 60_000,
      };
    });
  }

  async createReservationEvent(
    business: ConfiguracionNegocio,
    reservation: Reservation,
  ): Promise<string> {
    const eventId = createGoogleCalendarEventId(reservation.id);
    const existing = await this.api.getEvent(
      business.googleCalendarId,
      eventId,
    );
    if (existing) return this.validateExistingEvent(existing, reservation.id);

    const service = business.services.find(
      (candidate) => candidate.id === reservation.serviceId,
    );
    const description = [
      `Cliente: ${reservation.customerName}`,
      ...(reservation.customerPhone
        ? [`Teléfono: ${reservation.customerPhone}`]
        : []),
      `Servicio: ${service?.name ?? reservation.serviceId}`,
      `Reserva: ${reservation.id}`,
    ].join('\n');

    try {
      const created = await this.api.insertEvent(business.googleCalendarId, {
        id: eventId,
        summary: `Cita - ${reservation.customerName}`,
        description,
        start: {
          dateTime: reservation.startsAt.toISOString(),
          timeZone: business.timezone,
        },
        end: {
          dateTime: reservation.endsAt.toISOString(),
          timeZone: business.timezone,
        },
        extendedProperties: {
          private: {
            reservationId: reservation.id,
            businessId: business.businessId,
          },
        },
      });
      return this.validateExistingEvent(created, reservation.id);
    } catch (error) {
      if (getHttpStatus(error) !== 409) throw error;

      const duplicate = await this.api.getEvent(
        business.googleCalendarId,
        eventId,
      );
      if (!duplicate) throw error;
      return this.validateExistingEvent(duplicate, reservation.id);
    }
  }

  async deleteReservationEvent(
    business: ConfiguracionNegocio,
    reservation: Reservation,
  ): Promise<void> {
    await this.api.deleteEvent(
      business.googleCalendarId,
      reservation.googleCalendarEventId ??
        createGoogleCalendarEventId(reservation.id),
    );
  }

  async createSecondaryCalendar(summary: string, timeZone: string): Promise<{ id: string }> {
    if (!this.api.createSecondaryCalendar) {
      throw new Error('La API de Google Calendar no soporta crear calendarios en este contexto.');
    }
    return this.api.createSecondaryCalendar(summary, timeZone);
  }

  async setCalendarAcl(calendarId: string, email: string, role: 'reader' | 'writer' = 'writer'): Promise<void> {
    if (!this.api.setCalendarAcl) {
      throw new Error('La API de Google Calendar no soporta compartir calendarios en este contexto.');
    }
    await this.api.setCalendarAcl(calendarId, email, role);
  }

  private validateExistingEvent(
    event: CalendarEvent,
    reservationId: string,
  ): string {
    if (
      !event.id ||
      event.extendedProperties?.private?.reservationId !== reservationId
    ) {
      throw new Error(
        `El evento determinístico de Calendar no pertenece a la reserva "${reservationId}".`,
      );
    }
    return event.id;
  }
}
