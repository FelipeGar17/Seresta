import { createHash } from 'node:crypto';
import { google } from 'googleapis';
import type { calendar_v3 } from 'googleapis';
import type { ConfiguracionNegocio, Reservation } from '../../core/types.js';
import type { ExistingAppointment } from '../../core/booking/appointment-schedule.js';
import type { ReservationCalendar } from '../../core/reservations/reservation-calendar.js';
import { combineDateAndTime } from '../../core/time/business-time.js';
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
  config: any;
  created: Array<{ barberId: string; calendarId: string }>;
  errors: Array<{ barberId: string; message: string }>;
}

export async function ensureBarberCalendarsInConfig(
  connector: GoogleCalendarConnector,
  config: any,
): Promise<EnsureBarberCalendarsResult> {
  const barbers = Array.isArray(config?.barberos) ? [...config.barberos] : [];
  if (barbers.length === 0) {
    return { updated: false, config, created: [], errors: [] };
  }

  const created: Array<{ barberId: string; calendarId: string }> = [];
  const errors: Array<{ barberId: string; message: string }> = [];
  const timeZone = typeof config?.zonaHoraria === 'string' && config.zonaHoraria.trim()
    ? config.zonaHoraria.trim()
    : 'UTC';
  const businessName = typeof config?.nombre === 'string' && config.nombre.trim()
    ? config.nombre.trim()
    : 'Negocio';

  let updated = false;
  const nextBarbers = [];
  for (const barber of barbers) {
    const next = { ...barber };
    const calendarId = typeof (next.calendarId ?? next.googleCalendarId) === 'string'
      ? String(next.calendarId ?? next.googleCalendarId).trim()
      : '';
    if (!calendarId) {
      const barberName = typeof next.nombre === 'string' && next.nombre.trim()
        ? next.nombre.trim()
        : typeof next.name === 'string' && next.name.trim()
          ? next.name.trim()
          : String(next.id ?? 'Barbero');
      try {
        const createdCal = await connector.createSecondaryCalendar(`${businessName} - ${barberName}`, timeZone);
        next.calendarId = createdCal.id;
        next.calendarUrl = getGoogleCalendarWebUrl(createdCal.id);
        const shareEmail = typeof next.email === 'string' ? next.email.trim() : typeof next.shareEmail === 'string' ? next.shareEmail.trim() : '';
        if (shareEmail) {
          try {
            await connector.setCalendarAcl(createdCal.id, shareEmail, 'writer');
          } catch (error) {
            // Compartir es mejor esfuerzo; el calendario ya fue creado.
            const detail = error instanceof Error ? error.message : String(error);
            errors.push({ barberId: String(next.id ?? barberName), message: `Calendario creado pero no se pudo compartir: ${detail}` });
          }
        }
        created.push({ barberId: String(next.id ?? barberName), calendarId: createdCal.id });
        updated = true;
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        errors.push({ barberId: String(next.id ?? barberName), message: detail });
      }
    } else if (!next.calendarUrl) {
      next.calendarUrl = getGoogleCalendarWebUrl(calendarId);
      updated = true;
    }
    nextBarbers.push(next);
  }

  const nextConfig = { ...config, barberos: nextBarbers };
  const firstActive = nextBarbers.find((b) => (b.activo ?? b.active ?? true) && (b.calendarId ?? b.googleCalendarId));
  const mainCal = typeof nextConfig.calendarId === 'string' ? nextConfig.calendarId.trim() : '';
  if (!mainCal && firstActive) {
    nextConfig.calendarId = String(firstActive.calendarId ?? firstActive.googleCalendarId);
    updated = true;
  }

  return { updated, config: nextConfig, created, errors };
}

const getHttpStatus = (error: unknown): number | undefined => {
  if (typeof error !== 'object' || error === null) return undefined;
  if ('code' in error && typeof error.code === 'number') return error.code;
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
  if (typeof error !== 'object' || error === null) return undefined;
  const anyErr = error as any;
  const errors = anyErr.errors ?? anyErr.response?.data?.error?.errors;
  if (Array.isArray(errors) && errors[0] && typeof errors[0].reason === 'string') {
    return errors[0].reason;
  }
  const message = anyErr.message ?? anyErr.response?.data?.error?.message;
  return typeof message === 'string' ? message : undefined;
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

function isCalendarNotFound(error: unknown): boolean {
  if (getHttpStatus(error) !== 404) return false;
  const reason = (getGoogleErrorReason(error) ?? '').toLowerCase();
  // 404 en eventos se maneja aparte; en calendario suele ser notFound con dominio calendar/global
  return reason.includes('notfound') || reason.includes('not found') || reason.includes('calendar');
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
        // events.list sobre calendario inexistente devuelve 404 (notFound)
        if (getHttpStatus(error) === 404 || getHttpStatus(error) === 403 || getHttpStatus(error) === 401) {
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
        if (getHttpStatus(error) === 404) return null;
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
        if (getHttpStatus(error) === 404 || getHttpStatus(error) === 403 || getHttpStatus(error) === 401) {
          wrapCalendarAccessError(error, calendarId, 'crear el evento de la cita');
        }
        throw error;
      }
    },
    async deleteEvent(calendarId, eventId) {
      try {
        await calendar.events.delete({ calendarId, eventId });
      } catch (error) {
        if (getHttpStatus(error) === 404) {
          // Evento inexistente: idempotente. Si fuera el calendario, getHttpStatus
          // también es 404 pero no podemos distinguir con certeza aquí; tratamos
          // como éxito para no bloquear cancelaciones/reintentos.
          return;
        }
        if (getHttpStatus(error) === 403 || getHttpStatus(error) === 401) {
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
      const items: GoogleCalendarListItem[] = [];
      let pageToken: string | undefined;
      do {
        const response = await calendar.calendarList.list({
          maxResults: 250,
          showDeleted: false,
          showHidden: false,
          ...(pageToken ? { pageToken } : {}),
        });
        for (const item of response.data.items ?? []) {
          if (!item.id) continue;
          items.push({
            id: item.id,
            summary: item.summary ?? item.id,
            primary: item.primary === true,
            ...(item.accessRole ? { accessRole: item.accessRole } : {}),
            ...(item.timeZone ? { timeZone: item.timeZone } : {}),
          });
        }
        pageToken = response.data.nextPageToken ?? undefined;
      } while (pageToken);
      return items;
    },
    async getCalendarMetadata(calendarId) {
      try {
        const response = await calendar.calendars.get({ calendarId });
        const id = response.data.id ?? calendarId;
        return {
          id,
          summary: response.data.summary ?? id,
          primary: false,
          ...(response.data.timeZone ? { timeZone: response.data.timeZone } : {}),
        };
      } catch (error) {
        if (getHttpStatus(error) === 404) return null;
        if (getHttpStatus(error) === 403 || getHttpStatus(error) === 401) {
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
        if (getHttpStatus(error) === 404 || getHttpStatus(error) === 403 || getHttpStatus(error) === 401) {
          wrapCalendarAccessError(error, calendarId, 'renombrar el calendario');
        }
        throw error;
      }
    },
    async deleteCalendar(calendarId) {
      try {
        await calendar.calendars.delete({ calendarId });
      } catch (error) {
        if (getHttpStatus(error) === 404) return; // idempotente
        if (getHttpStatus(error) === 403 || getHttpStatus(error) === 401) {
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
