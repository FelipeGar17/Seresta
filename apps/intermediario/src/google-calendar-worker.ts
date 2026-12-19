import type {
  ConfiguracionNegocio,
  Reservation,
} from '../../../packages/core/src/types.js';
import type { ExistingAppointment } from '../../../packages/core/src/booking/appointment-schedule.js';
import type { ReservationCalendar } from '../../../packages/core/src/reservations/reservation-calendar.js';
import { combineDateAndTime } from '../../../packages/core/src/time/business-time.js';

export interface GoogleCalendarWorkerCredentials {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

interface GoogleEvent {
  id?: string;
  status?: string;
  transparency?: string;
  summary?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string> };
}

interface GoogleEventList {
  items?: GoogleEvent[];
  nextPageToken?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const getGoogleOAuthErrorCode = async (
  response: Response,
): Promise<string | undefined> => {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return undefined;
  }
  if (
    !isRecord(payload) ||
    typeof payload.error !== 'string' ||
    !/^[a-z][a-z0-9_-]{0,63}$/iu.test(payload.error)
  ) {
    return undefined;
  }
  return payload.error;
};

const parseGoogleEvent = (value: unknown): GoogleEvent => {
  if (!isRecord(value)) {
    throw new Error('Google Calendar returned an invalid event');
  }
  const event: GoogleEvent = {};
  for (const key of ['id', 'status', 'transparency', 'summary'] as const) {
    const field = value[key];
    if (field !== undefined) {
      if (typeof field !== 'string') {
        throw new Error(`Google Calendar returned an invalid event ${key}`);
      }
      event[key] = field;
    }
  }

  for (const key of ['start', 'end'] as const) {
    const field = value[key];
    if (field === undefined) continue;
    if (!isRecord(field)) {
      throw new Error(`Google Calendar returned an invalid event ${key}`);
    }
    const dateTime = field.dateTime;
    const date = field.date;
    if (
      (dateTime !== undefined && typeof dateTime !== 'string') ||
      (date !== undefined && typeof date !== 'string')
    ) {
      throw new Error(`Google Calendar returned an invalid event ${key}`);
    }
    event[key] = {
      ...(typeof dateTime === 'string' ? { dateTime } : {}),
      ...(typeof date === 'string' ? { date } : {}),
    };
  }

  const extendedProperties = value.extendedProperties;
  if (extendedProperties !== undefined) {
    if (!isRecord(extendedProperties)) {
      throw new Error('Google Calendar returned invalid event properties');
    }
    const privateProperties = extendedProperties.private;
    if (privateProperties !== undefined) {
      if (!isRecord(privateProperties)) {
        throw new Error('Google Calendar returned invalid private properties');
      }
      const parsedPrivate: Record<string, string> = {};
      for (const [key, field] of Object.entries(privateProperties)) {
        if (typeof field !== 'string') {
          throw new Error('Google Calendar returned invalid private properties');
        }
        parsedPrivate[key] = field;
      }
      event.extendedProperties = { private: parsedPrivate };
    }
  }
  return event;
};

const parseGoogleEventList = (value: unknown): GoogleEventList => {
  if (!isRecord(value)) {
    throw new Error('Google Calendar returned an invalid event list');
  }
  const items = value.items;
  const nextPageToken = value.nextPageToken;
  if (
    (items !== undefined && !Array.isArray(items)) ||
    (nextPageToken !== undefined && typeof nextPageToken !== 'string')
  ) {
    throw new Error('Google Calendar returned an invalid event list');
  }
  return {
    ...(items
      ? { items: items.map((item) => parseGoogleEvent(item)) }
      : {}),
    ...(typeof nextPageToken === 'string' ? { nextPageToken } : {}),
  };
};

const eventDateToIso = (
  value: GoogleEvent['start'],
  timeZone: string,
  eventId: string | undefined,
): string => {
  if (value?.dateTime) return new Date(value.dateTime).toISOString();
  if (value?.date) {
    const date = new Date(`${value.date}T00:00:00.000Z`);
    const midnight = combineDateAndTime(date, '00:00', timeZone);
    if (midnight) return midnight.toISOString();
  }
  throw new Error(
    `Google Calendar devolvió el evento "${eventId ?? '(sin id)'}" sin inicio o fin válido.`,
  );
};

const createEventId = async (reservationId: string): Promise<string> => {
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(reservationId),
    ),
  );
  const hex = [...digest]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return `appt${hex}`;
};

export const createWorkerCalendarConnector = (
  credentials: GoogleCalendarWorkerCredentials,
): ReservationCalendar => {
  let accessToken: string | undefined;
  let accessTokenExpiresAt = 0;

  const getAccessToken = async (): Promise<string> => {
    if (accessToken && accessTokenExpiresAt > Date.now()) return accessToken;

    const body = new URLSearchParams({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      refresh_token: credentials.refreshToken,
      grant_type: 'refresh_token',
    });
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!response.ok) {
      const errorCode = await getGoogleOAuthErrorCode(response);
      throw new Error(
        `Google OAuth token refresh failed with HTTP ${response.status}` +
          (errorCode ? ` (${errorCode})` : ''),
      );
    }

    const payload: unknown = await response.json();
    if (
      !isRecord(payload) ||
      typeof payload.access_token !== 'string' ||
      typeof payload.expires_in !== 'number'
    ) {
      throw new Error('Google OAuth returned an invalid access token response');
    }
    accessToken = payload.access_token;
    accessTokenExpiresAt =
      Date.now() + Math.max(0, payload.expires_in - 60) * 1000;
    return accessToken;
  };

  const request = async (
    calendarId: string,
    path: string,
    init: RequestInit = {},
  ): Promise<Response> => {
    const token = await getAccessToken();
    return fetch(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events${path}`,
      {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        },
      },
    );
  };

  const getEvent = async (
    calendarId: string,
    eventId: string,
  ): Promise<GoogleEvent | null> => {
    const response = await request(
      calendarId,
      `/${encodeURIComponent(eventId)}`,
    );
    if (response.status === 404 || response.status === 410) return null;
    if (!response.ok) {
      throw new Error(`Google Calendar event lookup failed with HTTP ${response.status}`);
    }
    return parseGoogleEvent(await response.json());
  };

  const validateReservationEvent = (
    event: GoogleEvent | null,
    reservationId: string,
  ): string => {
    if (
      !event ||
      typeof event.id !== 'string' ||
      event.extendedProperties?.private?.reservationId !== reservationId
    ) {
      throw new Error(
        `El evento de Google Calendar no coincide con la reserva "${reservationId}".`,
      );
    }
    return event.id;
  };

  return {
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

      const intervals: ExistingAppointment[] = [];
      let pageToken: string | undefined;
      const excludedEventId = excludeReservationId
        ? await createEventId(excludeReservationId)
        : undefined;
      do {
        const query = new URLSearchParams({
          timeMin: from.toISOString(),
          timeMax: to.toISOString(),
          singleEvents: 'true',
          orderBy: 'startTime',
          showDeleted: 'false',
          maxResults: '2500',
        });
        if (pageToken) query.set('pageToken', pageToken);
        const response = await request(
          business.googleCalendarId,
          `?${query.toString()}`,
        );
        if (!response.ok) {
          throw new Error(
            `Google Calendar availability request failed with HTTP ${response.status}`,
          );
        }

        const eventList = parseGoogleEventList(await response.json());
        for (const event of eventList.items ?? []) {
          if (
            event.status === 'cancelled' ||
            event.transparency === 'transparent'
          ) {
            continue;
          }
          const eventId = typeof event.id === 'string' ? event.id : undefined;
          if (excludedEventId && eventId === excludedEventId) {
            continue;
          }
          const startsAt = new Date(
            eventDateToIso(event.start, business.timezone, eventId),
          );
          const endsAt = new Date(
            eventDateToIso(event.end, business.timezone, eventId),
          );
          if (startsAt >= endsAt) {
            throw new Error('Google Calendar devolvió un intervalo inválido.');
          }
          intervals.push({
            startsAt,
            endsAt,
            durationMinutes: (endsAt.getTime() - startsAt.getTime()) / 60_000,
          });
        }
        pageToken = eventList.nextPageToken;
      } while (pageToken);

      return intervals;
    },

    async createReservationEvent(
      business: ConfiguracionNegocio,
      reservation: Reservation,
    ): Promise<string> {
      const eventId = await createEventId(reservation.id);
      const existing = await getEvent(business.googleCalendarId, eventId);
      if (existing) return validateReservationEvent(existing, reservation.id);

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
      const response = await request(business.googleCalendarId, '', {
        method: 'POST',
        body: JSON.stringify({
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
        }),
      });
      if (response.status === 409) {
        return validateReservationEvent(
          await getEvent(business.googleCalendarId, eventId),
          reservation.id,
        );
      }
      if (!response.ok) {
        throw new Error(
          `Google Calendar event creation failed with HTTP ${response.status}`,
        );
      }
      return validateReservationEvent(
        parseGoogleEvent(await response.json()),
        reservation.id,
      );
    },

    async deleteReservationEvent(
      business: ConfiguracionNegocio,
      reservation: Reservation,
    ): Promise<void> {
      const eventId =
        reservation.googleCalendarEventId ??
        (await createEventId(reservation.id));
      const response = await request(
        business.googleCalendarId,
        `/${encodeURIComponent(eventId)}`,
        { method: 'DELETE' },
      );
      if (response.status === 404 || response.status === 410) return;
      if (!response.ok) {
        throw new Error(
          `Google Calendar event deletion failed with HTTP ${response.status}`,
        );
      }
    },
  };
};
