import { readFileSync } from 'node:fs';
import type {
  BookingPolicy,
  BusinessClosure,
  BusinessType,
  ConfiguracionNegocio,
  Service,
  StaffLabel,
  Weekday,
  WeeklyBusinessHours,
} from '../types.js';
import {
  BUSINESS_TYPES,
  normalizeBusinessType,
} from './business-profiles.js';
import {
  parseTimeToMinutes,
  WEEKDAY_ORDER,
} from '../time/business-time.js';
import { normalizeIntent } from '../nlp/normalize.js';
import {
  DEFAULT_APPOINTMENT_INTERVAL_MINUTES,
  isValidAppointmentInterval,
} from '../booking/appointment-schedule.js';

declare const validatedConfigurationBrand: unique symbol;

export type ValidatedConfiguracionNegocio = ConfiguracionNegocio & {
  readonly [validatedConfigurationBrand]: true;
};

const validatedConfigurations = new WeakSet<object>();

export interface ExternalServiceConfig {
  id: string;
  nombre: string;
  descripcion?: string;
  aliases?: string[];
  precio: number;
  duracionMinutos: number;
  activo: boolean;
  businessId?: string;
}

export interface ExternalClosureConfig {
  fecha: string;
  motivo?: string;
}

export interface ExternalBookingPolicyConfig {
  anticipacionMinimaMinutos?: number;
  maximoDiasAnticipacion?: number;
  intervaloAgendaMinutos?: number;
  appointmentIntervalMinutes?: number;
}

export interface ExternalBusinessHoursInterval {
  abreA: string;
  cierraA: string;
}

export interface ExternalBarberConfig {
  id: string;
  nombre: string;
  activo?: boolean;
  calendarId?: string;
  calendarUrl?: string;
  email?: string;
  serviceIds?: string[];
  horariosAtencion?: Partial<Record<Weekday, ExternalBusinessHoursInterval[]>>;
  cierres?: ExternalClosureConfig[];
}

export interface ExternalStaffLabelConfig {
  singular: string;
  plural: string;
}

export interface ExternalBusinessConfig {
  businessId: string;
  nombre: string;
  tipoNegocio?: string;
  businessType?: BusinessType;
  etiquetaProfesional?: ExternalStaffLabelConfig;
  staffLabel?: ExternalStaffLabelConfig;
  zonaHoraria: string;
  whatsappNumero: string;
  calendarId: string;
  servicios: ExternalServiceConfig[];
  metodosPago?: string[];
  horariosAtencion: Partial<
    Record<Weekday, ExternalBusinessHoursInterval[]>
  >;
  cierres?: ExternalClosureConfig[];
  politicaReservas?: ExternalBookingPolicyConfig;
  // Alias compatible del intervalo; la ubicación recomendada es dentro de
  // `politicaReservas`.
  intervaloAgendaMinutos?: number;
  barberos?: ExternalBarberConfig[];
  profesionales?: ExternalBarberConfig[];
  equipo?: ExternalBarberConfig[];
}

export class ConfigurationError extends Error {
  constructor(public readonly field: string, message: string) {
    super(`Configuración inválida en "${field}": ${message}`);
    this.name = 'ConfigurationError';
  }
}

export function assertValidatedBusinessConfig(
  config: ConfiguracionNegocio,
): asserts config is ValidatedConfiguracionNegocio {
  if (!validatedConfigurations.has(config)) {
    throw new ConfigurationError(
      'configuracion',
      'debe provenir de loadBusinessConfig() o parseBusinessConfig()',
    );
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const requiredString = (
  value: unknown,
  field: string,
): string => {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ConfigurationError(field, 'debe ser un texto no vacío');
  }
  return value.trim();
};

const requiredArray = (value: unknown, field: string): unknown[] => {
  if (!Array.isArray(value)) {
    throw new ConfigurationError(field, 'debe ser un arreglo');
  }
  return value;
};

const optionalStringArray = (
  value: unknown,
  field: string,
): string[] | undefined => {
  if (value === undefined) return undefined;
  const values = requiredArray(value, field);
  return values.map((entry, index) =>
    requiredString(entry, `${field}[${index}]`),
  );
};

const parseService = (
  value: unknown,
  index: number,
  businessId: string,
): Service => {
  const field = `servicios[${index}]`;
  if (!isRecord(value)) {
    throw new ConfigurationError(field, 'debe ser un objeto');
  }

  const serviceBusinessId =
    value.businessId === undefined
      ? businessId
      : requiredString(value.businessId, `${field}.businessId`);
  if (serviceBusinessId !== businessId) {
    throw new ConfigurationError(
      `${field}.businessId`,
      `debe coincidir con businessId "${businessId}"`,
    );
  }

  const price = value.precio;
  if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) {
    throw new ConfigurationError(
      `${field}.precio`,
      'debe ser un número finito mayor o igual que cero',
    );
  }

  const duration = value.duracionMinutos;
  if (
    typeof duration !== 'number' ||
    !Number.isInteger(duration) ||
    duration <= 0
  ) {
    throw new ConfigurationError(
      `${field}.duracionMinutos`,
      'debe ser un entero positivo',
    );
  }

  const name = requiredString(value.nombre, `${field}.nombre`);
  const id = requiredString(value.id, `${field}.id`);
  const aliases = optionalStringArray(value.aliases, `${field}.aliases`);

  if (
    value.descripcion !== undefined &&
    typeof value.descripcion !== 'string'
  ) {
    throw new ConfigurationError(
      `${field}.descripcion`,
      'debe ser un texto',
    );
  }

  if (typeof value.activo !== 'boolean') {
    throw new ConfigurationError(`${field}.activo`, 'debe ser booleano');
  }

  return {
    id,
    businessId,
    name,
    description:
      typeof value.descripcion === 'string' ? value.descripcion : undefined,
    aliases,
    price,
    durationMinutes: duration,
    active: value.activo,
  };
};

const normalized = (value: string): string => normalizeIntent(value);

const validateServiceCollisions = (services: Service[]): void => {
  const ids = new Set<string>();
  const phrases = new Map<string, string>();

  services.forEach((service, index) => {
    if (ids.has(service.id)) {
      throw new ConfigurationError(
        `servicios[${index}].id`,
        `el identificador "${service.id}" está duplicado`,
      );
    }
    ids.add(service.id);

    const servicePhrases = [service.name, ...(service.aliases ?? [])];
    servicePhrases.forEach((phrase, phraseIndex) => {
      const key = normalized(phrase);
      if (!key) {
        throw new ConfigurationError(
          `servicios[${index}].${phraseIndex === 0 ? 'nombre' : 'aliases'}`,
          'no puede estar vacío',
        );
      }

      const previousService = phrases.get(key);
      if (previousService !== undefined) {
        throw new ConfigurationError(
          `servicios[${index}]`,
          `el nombre o alias "${phrase}" entra en conflicto con ${previousService}`,
        );
      }
      phrases.set(key, `servicio "${service.id}"`);
    });
  });
};

const parseHoursObject = (
  value: unknown,
  field: string,
  options: { allowEmpty?: boolean } = {},
): WeeklyBusinessHours => {
  if (!isRecord(value)) {
    throw new ConfigurationError(field, 'debe ser un objeto');
  }

  const result: WeeklyBusinessHours = {};
  for (const [day, intervals] of Object.entries(value)) {
    if (!WEEKDAY_ORDER.includes(day as Weekday)) {
      throw new ConfigurationError(`${field}.${day}`, 'día de la semana desconocido');
    }
    if (!Array.isArray(intervals)) {
      throw new ConfigurationError(`${field}.${day}`, 'debe ser un arreglo de intervalos');
    }

    let previousClose = -1;
    result[day as Weekday] = intervals.map((entry, index) => {
      if (!isRecord(entry)) {
        throw new ConfigurationError(`${field}.${day}[${index}]`, 'debe ser un objeto');
      }
      const opensAt = requiredString(
        entry.abreA ?? entry.opensAt,
        `${field}.${day}[${index}].abreA`,
      );
      const closesAt = requiredString(
        entry.cierraA ?? entry.closesAt,
        `${field}.${day}[${index}].cierraA`,
      );
      const opening = parseTimeToMinutes(opensAt);
      const closing = parseTimeToMinutes(closesAt);
      if (opening === undefined || closing === undefined || opening >= closing) {
        throw new ConfigurationError(
          `${field}.${day}[${index}]`,
          'debe contener horas HH:mm válidas y abreA debe ser anterior a cierraA',
        );
      }
      if (opening < previousClose) {
        throw new ConfigurationError(
          `${field}.${day}[${index}]`,
          'los intervalos no pueden superponerse ni estar desordenados',
        );
      }
      previousClose = closing;
      return { opensAt, closesAt };
    });
  }

  if (
    !options.allowEmpty &&
    !Object.values(result).some(
      (intervals) => intervals !== undefined && intervals.length > 0,
    )
  ) {
    throw new ConfigurationError(field, 'debe contener al menos un día con intervalos operativos');
  }

  return result;
};

const parseHours = (value: unknown): WeeklyBusinessHours => {
  if (!isRecord(value)) {
    throw new ConfigurationError('horariosAtencion', 'es obligatorio y debe ser un objeto');
  }
  return parseHoursObject(value, 'horariosAtencion');
};

const parseClosures = (value: unknown, field = 'cierres'): BusinessClosure[] | undefined => {
  if (value === undefined) return undefined;
  const closures = requiredArray(value, field);
  const dates = new Set<string>();

  return closures.map((entry, index) => {
    const itemField = `${field}[${index}]`;
    if (!isRecord(entry)) {
      throw new ConfigurationError(itemField, 'debe ser un objeto');
    }
    const record = entry as Record<string, unknown>;
    const date = requiredString(record.fecha ?? record.date, `${itemField}.fecha`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new ConfigurationError(`${itemField}.fecha`, 'debe usar el formato YYYY-MM-DD');
    }
    const parsed = new Date(`${date}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      throw new ConfigurationError(`${itemField}.fecha`, 'no es una fecha válida');
    }
    if (dates.has(date)) {
      throw new ConfigurationError(`${itemField}.fecha`, `la fecha "${date}" está duplicada`);
    }
    dates.add(date);
    const reason = record.motivo ?? record.reason;
    if (reason !== undefined && typeof reason !== 'string') {
      throw new ConfigurationError(`${itemField}.motivo`, 'debe ser un texto');
    }
    return { date, ...(typeof reason === 'string' && reason.trim() ? { reason: reason.trim() } : {}) };
  });
};

const parseServiceIds = (value: unknown, field: string, serviceIds: Set<string>): string[] => {
  const items = requiredArray(value, field);
  const seen = new Set<string>();
  return items.map((entry, index) => {
    const id = requiredString(entry, `${field}[${index}]`);
    if (!serviceIds.has(id)) {
      throw new ConfigurationError(`${field}[${index}]`, `el servicio "${id}" no existe en la configuración`);
    }
    if (seen.has(id)) {
      throw new ConfigurationError(`${field}[${index}]`, `el servicio "${id}" está duplicado`);
    }
    seen.add(id);
    return id;
  });
};

const parseBusinessType = (
  input: Record<string, unknown>,
): BusinessType | undefined => {
  const rawEs = input.tipoNegocio;
  const rawEn = input.businessType;
  if (rawEs === undefined && rawEn === undefined) return undefined;

  const parseSingle = (value: unknown, field: string): BusinessType => {
    const raw = requiredString(value, field);
    const resolved = normalizeBusinessType(raw);
    if (!resolved) {
      throw new ConfigurationError(
        field,
        `tipo de negocio desconocido "${raw}"; valores permitidos: ${BUSINESS_TYPES.join(', ')}`,
      );
    }
    return resolved;
  };

  const esType =
    rawEs === undefined ? undefined : parseSingle(rawEs, 'tipoNegocio');
  const enType =
    rawEn === undefined ? undefined : parseSingle(rawEn, 'businessType');

  if (esType !== undefined && enType !== undefined && esType !== enType) {
    throw new ConfigurationError(
      'tipoNegocio',
      'no puede diferir de businessType',
    );
  }

  return esType ?? enType;
};

const parseStaffLabel = (
  input: Record<string, unknown>,
): StaffLabel | undefined => {
  const rawEs = input.etiquetaProfesional;
  const rawEn = input.staffLabel;
  if (rawEs === undefined && rawEn === undefined) return undefined;

  const parseSingle = (value: unknown, field: string): StaffLabel => {
    if (!isRecord(value)) {
      throw new ConfigurationError(
        field,
        'debe ser un objeto con "singular" y "plural"',
      );
    }
    return {
      singular: requiredString(value.singular, `${field}.singular`),
      plural: requiredString(value.plural, `${field}.plural`),
    };
  };

  const esLabel =
    rawEs === undefined
      ? undefined
      : parseSingle(rawEs, 'etiquetaProfesional');
  const enLabel =
    rawEn === undefined ? undefined : parseSingle(rawEn, 'staffLabel');

  if (
    esLabel !== undefined &&
    enLabel !== undefined &&
    (esLabel.singular !== enLabel.singular || esLabel.plural !== enLabel.plural)
  ) {
    throw new ConfigurationError(
      'etiquetaProfesional',
      'no puede diferir de staffLabel',
    );
  }

  return esLabel ?? enLabel;
};

const resolveStaffCollection = (
  input: Record<string, unknown>,
): { value: unknown; fieldName: string } => {
  const candidates = [
    ['barberos', input.barberos],
    ['profesionales', input.profesionales],
    ['equipo', input.equipo],
  ] as const;
  const defined = candidates.filter(([, entry]) => entry !== undefined);
  if (defined.length > 1) {
    throw new ConfigurationError(
      defined[1][0],
      `no se puede definir simultáneamente con "${defined[0][0]}"; usa una sola lista de profesionales`,
    );
  }
  return defined[0]
    ? { value: defined[0][1], fieldName: defined[0][0] }
    : { value: undefined, fieldName: 'barberos' };
};

const parseBarbers = (
  value: unknown,
  serviceIds: Set<string>,
  rootField = 'barberos',
): ConfiguracionNegocio['barbers'] => {
  if (value === undefined) return undefined;
  const items = requiredArray(value, rootField);
  const ids = new Set<string>();

  return items.map((entry, index) => {
    const field = `${rootField}[${index}]`;
    if (!isRecord(entry)) {
      throw new ConfigurationError(field, 'debe ser un objeto');
    }
    const id = requiredString(entry.id, `${field}.id`);
    if (ids.has(id)) {
      throw new ConfigurationError(`${field}.id`, `el identificador "${id}" está duplicado`);
    }
    ids.add(id);
    const name = requiredString(entry.nombre ?? entry.name, `${field}.nombre`);
    const active =
      entry.activo === undefined && entry.active === undefined
        ? true
        : typeof (entry.activo ?? entry.active) === 'boolean'
          ? ((entry.activo ?? entry.active) as boolean)
          : (() => {
              throw new ConfigurationError(`${field}.activo`, 'debe ser booleano');
            })();
    const calendarIdRaw = entry.calendarId ?? entry.googleCalendarId;
    const calendarId =
      calendarIdRaw === undefined ? undefined : requiredString(calendarIdRaw, `${field}.calendarId`);
    const emailRaw = entry.email ?? entry.shareEmail;
    const shareEmail =
      emailRaw === undefined ? undefined : requiredString(emailRaw, `${field}.email`);
    const calendarUrlRaw = (entry as Record<string, unknown>).calendarUrl;
    const calendarUrl =
      calendarUrlRaw === undefined ? undefined : requiredString(calendarUrlRaw, `${field}.calendarUrl`);

    const serviceIdsValue =
      (entry.serviceIds ?? (entry as Record<string, unknown>).serviciosIds) as unknown;
    const barberServiceIds =
      serviceIdsValue === undefined
        ? undefined
        : parseServiceIds(serviceIdsValue, `${field}.serviceIds`, serviceIds);

    const hoursRaw = entry.horariosAtencion ?? entry.businessHours;
    const businessHours =
      hoursRaw === undefined ? undefined : parseHoursObject(hoursRaw, `${field}.horariosAtencion`);
    const barberClosuresRaw = (entry as Record<string, unknown>).cierres ?? (entry as Record<string, unknown>).closures;
    const barberClosures = parseClosures(barberClosuresRaw, `${field}.cierres`);

    return {
      id,
      name,
      active,
      ...(calendarId ? { googleCalendarId: calendarId } : {}),
      ...(shareEmail ? { shareEmail } : {}),
      ...(calendarUrl ? { calendarUrl } : {}),
      ...(barberServiceIds ? { serviceIds: barberServiceIds } : {}),
      ...(businessHours ? { businessHours } : {}),
      ...(barberClosures && barberClosures.length > 0 ? { closures: barberClosures } : {}),
    } as NonNullable<ConfiguracionNegocio['barbers']>[number];
  });
};

const parsePolicy = (
  value: unknown,
  topLevelInterval: unknown,
): BookingPolicy => {
  if (value !== undefined && !isRecord(value)) {
    throw new ConfigurationError('politicaReservas', 'debe ser un objeto');
  }

  const policy = value as Record<string, unknown> | undefined;
  const rawMinimumNotice =
    policy?.anticipacionMinimaMinutos ?? policy?.minimumNoticeMinutes;
  const rawMaxDaysAhead =
    policy?.maximoDiasAnticipacion ?? policy?.maxDaysAhead;
  const nestedInterval =
    policy?.intervaloAgendaMinutos ?? policy?.appointmentIntervalMinutes;

  if (
    nestedInterval !== undefined &&
    topLevelInterval !== undefined &&
    nestedInterval !== topLevelInterval
  ) {
    throw new ConfigurationError(
      'politicaReservas.intervaloAgendaMinutos',
      'no puede diferir de intervaloAgendaMinutos',
    );
  }

  for (const [field, entry] of [
    ['politicaReservas.anticipacionMinimaMinutos', rawMinimumNotice],
    ['politicaReservas.maximoDiasAnticipacion', rawMaxDaysAhead],
  ] as const) {
    if (
      entry !== undefined &&
      (typeof entry !== 'number' || !Number.isInteger(entry) || entry < 0)
    ) {
      throw new ConfigurationError(field, 'debe ser un entero mayor o igual que cero');
    }
  }

  const rawInterval =
    nestedInterval ?? topLevelInterval ?? DEFAULT_APPOINTMENT_INTERVAL_MINUTES;
  if (!isValidAppointmentInterval(rawInterval)) {
    const field =
      nestedInterval !== undefined
        ? 'politicaReservas.intervaloAgendaMinutos'
        : 'intervaloAgendaMinutos';
    throw new ConfigurationError(
      field,
      'debe ser un entero positivo de minutos y como máximo 1440',
    );
  }

  return {
    minimumNoticeMinutes:
      typeof rawMinimumNotice === 'number' ? rawMinimumNotice : undefined,
    maxDaysAhead:
      typeof rawMaxDaysAhead === 'number' ? rawMaxDaysAhead : undefined,
    appointmentIntervalMinutes: rawInterval,
  };
};

const validateTimeZone = (timeZone: string): void => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format();
  } catch {
    throw new ConfigurationError('zonaHoraria', `zona horaria inválida "${timeZone}"`);
  }
};

export function parseBusinessConfig(
  input: unknown,
): ValidatedConfiguracionNegocio {
  if (!isRecord(input)) {
    throw new ConfigurationError('raíz', 'debe ser un objeto JSON');
  }

  const businessId = requiredString(input.businessId, 'businessId');
  const name = requiredString(input.nombre, 'nombre');
  const businessType = parseBusinessType(input);
  const staffLabel = parseStaffLabel(input);
  const timezone = requiredString(input.zonaHoraria, 'zonaHoraria');
  validateTimeZone(timezone);
  const whatsappNumber = requiredString(input.whatsappNumero, 'whatsappNumero');
  const rawServices = requiredArray(input.servicios, 'servicios');
  if (rawServices.length === 0) {
    throw new ConfigurationError('servicios', 'debe contener al menos un servicio');
  }

  const services = rawServices.map((entry, index) =>
    parseService(entry, index, businessId),
  );
  validateServiceCollisions(services);

  const paymentMethods = optionalStringArray(input.metodosPago, 'metodosPago');
  const businessHours = parseHours(input.horariosAtencion);
  const closures = parseClosures(input.cierres);
  const bookingPolicy = parsePolicy(
    input.politicaReservas,
    input.intervaloAgendaMinutos,
  );
  const serviceIdSet = new Set(services.map((s) => s.id));
  const staffCollection = resolveStaffCollection(input);
  const barbers = parseBarbers(
    staffCollection.value,
    serviceIdSet,
    staffCollection.fieldName,
  );

  const rawCalendarId = input.calendarId;
  let googleCalendarId =
    typeof rawCalendarId === 'string' ? rawCalendarId.trim() : '';
  if (!googleCalendarId) {
    const barberCalendar = (barbers ?? []).find(
      (b) => b.active && b.googleCalendarId?.trim(),
    )?.googleCalendarId;
    if (barberCalendar) {
      googleCalendarId = barberCalendar;
    } else if (barbers && barbers.length > 0) {
      // Se provisionará al crear/asignar calendarios (p.ej. "Crear calendarios faltantes").
      googleCalendarId = 'pending-calendar';
    } else {
      throw new ConfigurationError('calendarId', 'debe ser un texto no vacío');
    }
  }

  const config: ConfiguracionNegocio = {
    businessId,
    name,
    ...(businessType ? { businessType } : {}),
    ...(staffLabel ? { staffLabel } : {}),
    timezone,
    whatsappNumber,
    googleCalendarId,
    services,
    paymentMethods,
    businessHours,
    closures,
    bookingPolicy,
    ...(barbers ? { barbers } : {}),
  };

  validatedConfigurations.add(config);
  return config as ValidatedConfiguracionNegocio;
}

export function loadBusinessConfig(
  filePath: string,
): ValidatedConfiguracionNegocio {
  let content: string;
  try {
    content = readFileSync(filePath, 'utf8');
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ConfigurationError('archivo', `no se pudo leer "${filePath}": ${reason}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content) as unknown;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ConfigurationError('archivo', `JSON inválido: ${reason}`);
  }

  return parseBusinessConfig(parsed);
}

export const loadConfig = loadBusinessConfig;
