/**
 * Modelo del asistente de primera ejecución.
 *
 * Contiene solo lógica pura: pasos, validaciones por paso y construcción del
 * `negocio.json` final. La interfaz (`FirstRunWizard`) queda delgada y las
 * reglas propias del negocio siguen viviendo en `load-config.ts`; aquí se
 * replican únicamente como ayuda temprana para no dejar avanzar con datos que
 * el backend rechazará.
 */

import {
  WEEKDAYS,
  configToFormDraft,
  formDraftToConfig,
} from './config-model.js';
import type {
  BusinessFormDraft,
  JsonObject,
  WeekdayKey,
} from './config-model.js';

export type FirstRunStepId =
  | 'business'
  | 'services'
  | 'hours'
  | 'team'
  | 'calendar'
  | 'review';

export interface FirstRunStepDefinition {
  id: FirstRunStepId;
  /** Nombre corto para el indicador de pasos. */
  label: string;
  title: string;
  description: string;
}

export const FIRST_RUN_STEPS: ReadonlyArray<FirstRunStepDefinition> = [
  {
    id: 'business',
    label: 'Negocio',
    title: 'Cuéntame de tu negocio',
    description:
      'Estos datos aparecen en los mensajes de WhatsApp y definen cómo se calculan «hoy» y «mañana».',
  },
  {
    id: 'services',
    label: 'Servicios',
    title: '¿Qué servicios ofreces?',
    description:
      'Cada servicio define cuánto tiempo bloquea Seresta en tu calendario. Puedes ajustar precios después.',
  },
  {
    id: 'hours',
    label: 'Horarios',
    title: '¿Cuándo atiendes?',
    description:
      'Marca los días de apertura y sus tramos. Si cierras al mediodía, agrega un segundo tramo.',
  },
  {
    id: 'team',
    label: 'Equipo',
    title: '¿Quién atiende las citas?',
    description:
      'Si trabaja más de una persona, agrégalas aquí. Seresta creará un calendario para cada barbero con Google conectado.',
  },
  {
    id: 'calendar',
    label: 'Calendario',
    title: 'Conecta tu calendario',
    description:
      'Seresta agenda las citas en Google Calendar. Elige el calendario del negocio o crea uno nuevo.',
  },
  {
    id: 'review',
    label: 'Listo',
    title: 'Revisa y empieza',
    description:
      'Comprueba el resumen. Al guardar, Seresta queda configurada para atender por WhatsApp.',
  },
];

export interface FirstRunIssue {
  message: string;
}

export interface FirstRunCheck {
  ok: boolean;
  issues: FirstRunIssue[];
}

export interface FirstRunStepIssue extends FirstRunIssue {
  step: FirstRunStepId;
}

export interface FirstRunOverallCheck {
  ok: boolean;
  issues: FirstRunStepIssue[];
}

const WHATSAPP_MIN_DIGITS = 8;
const WHATSAPP_MAX_DIGITS = 15;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function check(issues: FirstRunIssue[]): FirstRunCheck {
  return { ok: issues.length === 0, issues };
}

function issue(message: string): FirstRunIssue {
  return { message };
}

export function createFirstRunDraft(config?: JsonObject): BusinessFormDraft {
  return configToFormDraft(config);
}

/** Zona horaria IANA válida según `Intl` (la misma regla que valida el backend). */
export function isTimeZoneValid(timeZone: string): boolean {
  const value = timeZone.trim();
  if (!value) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format();
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

/** Solo dígitos, como espera `whatsappNumero` en la configuración. */
export function normalizeWhatsappDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

function timeToMinutes(value: string): number | undefined {
  if (!TIME_PATTERN.test(value)) return undefined;
  const [hours, minutes] = value.split(':').map(Number);
  if (hours === undefined || minutes === undefined) return undefined;
  return hours * 60 + minutes;
}

export function validateBusinessStep(draft: BusinessFormDraft): FirstRunCheck {
  const issues: FirstRunIssue[] = [];
  const name = draft.name.trim();
  const digits = normalizeWhatsappDigits(draft.whatsappNumber);

  if (!name) {
    issues.push(issue('Escribe el nombre del negocio.'));
  } else if (name.length > 80) {
    issues.push(issue('El nombre del negocio no debe superar 80 caracteres.'));
  }

  if (digits.length < WHATSAPP_MIN_DIGITS || digits.length > WHATSAPP_MAX_DIGITS) {
    issues.push(
      issue(
        'El número de WhatsApp debe incluir el código de país (entre 8 y 15 dígitos). Ejemplo: 573001112233.',
      ),
    );
  }

  if (!isTimeZoneValid(draft.timeZone)) {
    issues.push(
      issue('Elige una zona horaria válida, por ejemplo America/Bogota.'),
    );
  }

  return check(issues);
}

export function validateServicesStep(draft: BusinessFormDraft): FirstRunCheck {
  const issues: FirstRunIssue[] = [];
  const kept = draft.services.filter(
    (service) =>
      service.name.trim() !== '' ||
      service.id.trim() !== '' ||
      (service.originalId ?? '').trim() !== '',
  );

  if (kept.length === 0) {
    issues.push(issue('Agrega al menos un servicio para poder tomar citas.'));
  }

  const names = new Map<string, number>();
  kept.forEach((service, index) => {
    const label = service.name.trim() || `Servicio ${index + 1}`;
    if (!service.name.trim()) {
      issues.push(issue(`El servicio «${label}» necesita un nombre.`));
    }
    if (!Number.isInteger(service.durationMinutes) || service.durationMinutes <= 0) {
      issues.push(
        issue(`La duración de «${label}» debe ser un número entero de minutos mayor que cero.`),
      );
    }
    if (!Number.isFinite(service.price) || service.price < 0) {
      issues.push(issue(`El precio de «${label}» debe ser un número mayor o igual que cero.`));
    }
    const key = service.name.trim().toLowerCase();
    if (key) {
      const previous = names.get(key);
      if (previous !== undefined) {
        issues.push(
          issue(`Los servicios «${previous + 1}» y «${index + 1}» tienen el mismo nombre; usa nombres distintos.`),
        );
      } else {
        names.set(key, index);
      }
    }
  });

  return check(issues);
}

function checkDayHours(
  day: WeekdayKey,
  slots: BusinessFormDraft['businessHours'][WeekdayKey],
  issues: FirstRunIssue[],
): number {
  const dayLabel = WEEKDAYS.find((entry) => entry.key === day)?.label ?? day;
  let previousClose = -1;
  let validSlots = 0;

  for (const slot of slots) {
    const opens = slot.opensAt.trim();
    const closes = slot.closesAt.trim();
    // Un tramo completamente vacío se descarta al guardar: no es un error.
    if (!opens && !closes) continue;

    const opening = timeToMinutes(opens);
    const closing = timeToMinutes(closes);
    if (opening === undefined || closing === undefined || opening >= closing) {
      issues.push(
        issue(`El horario de ${dayLabel} tiene un tramo inválido: la apertura debe ser anterior al cierre.`),
      );
      continue;
    }
    if (opening < previousClose) {
      issues.push(
        issue(`Los tramos de ${dayLabel} se superponen o están desordenados.`),
      );
      continue;
    }
    previousClose = closing;
    validSlots += 1;
  }

  return validSlots;
}

export function validateHoursStep(draft: BusinessFormDraft): FirstRunCheck {
  const issues: FirstRunIssue[] = [];
  let totalValidSlots = 0;
  for (const day of WEEKDAYS) {
    totalValidSlots += checkDayHours(day.key, draft.businessHours[day.key], issues);
  }

  if (issues.length === 0 && totalValidSlots === 0) {
    issues.push(issue('Marca al menos un día con horario de atención.'));
  }

  return check(issues);
}

export function validateTeamStep(draft: BusinessFormDraft): FirstRunCheck {
  const issues: FirstRunIssue[] = [];
  const names = new Map<string, number>();

  draft.barbers.forEach((barber, index) => {
    const name = barber.name.trim();
    if (!name) {
      issues.push(issue(`El barbero #${index + 1} necesita un nombre.`));
      return;
    }
    const key = name.toLowerCase();
    const previous = names.get(key);
    if (previous !== undefined) {
      issues.push(issue(`«${name}» está repetido; usa nombres distintos para cada barbero.`));
    } else {
      names.set(key, index);
    }
    const email = barber.email.trim();
    if (email && !EMAIL_PATTERN.test(email)) {
      issues.push(issue(`El correo de «${name}» no parece válido.`));
    }
  });

  return check(issues);
}

export function validateCalendarStep(draft: BusinessFormDraft): FirstRunCheck {
  if (!draft.calendarId.trim()) {
    return check([issue('Elige un calendario de tu cuenta de Google o crea uno nuevo.')]);
  }
  return check([]);
}

/** Estado de cada paso con el borrador actual; `review` resume a los demás. */
export function firstRunStepChecks(
  draft: BusinessFormDraft,
): Record<FirstRunStepId, FirstRunCheck> {
  const business = validateBusinessStep(draft);
  const services = validateServicesStep(draft);
  const hours = validateHoursStep(draft);
  const team = validateTeamStep(draft);
  const calendar = validateCalendarStep(draft);
  const previous = [business, services, hours, team, calendar];
  const review = check(previous.flatMap((result) => result.issues));
  return { business, services, hours, team, calendar, review };
}

export function validateFirstRunDraft(draft: BusinessFormDraft): FirstRunOverallCheck {
  const checks = firstRunStepChecks(draft);
  const issues: FirstRunStepIssue[] = [];
  for (const step of FIRST_RUN_STEPS) {
    if (step.id === 'review') continue;
    for (const entry of checks[step.id].issues) {
      issues.push({ step: step.id, message: entry.message });
    }
  }
  return { ok: issues.length === 0, issues };
}

/** Primer paso con problemas, para llevar al usuario justo allí. */
export function firstFailingStep(draft: BusinessFormDraft): FirstRunStepId | undefined {
  const checks = firstRunStepChecks(draft);
  for (const step of FIRST_RUN_STEPS) {
    if (step.id === 'review') continue;
    if (!checks[step.id].ok) return step.id;
  }
  return undefined;
}

export function firstRunToConfig(
  draft: BusinessFormDraft,
  originalRaw: JsonObject | undefined,
): JsonObject {
  return formDraftToConfig(draft, originalRaw);
}

/** Resumen legible de los días abiertos, p. ej. «Lun–Sáb · 09:00–19:00». */
export function summarizeWeeklyHours(draft: BusinessFormDraft): string {
  const openDays = WEEKDAYS.filter((day) => {
    const slots = draft.businessHours[day.key];
    return slots.some((slot) => slot.opensAt.trim() || slot.closesAt.trim());
  });
  if (openDays.length === 0) return 'Sin horarios marcados';
  const labels = openDays.map((day) => day.shortLabel).join(', ');
  const firstSlot = draft.businessHours[openDays[0]?.key ?? 'monday'][0];
  const range =
    firstSlot && firstSlot.opensAt && firstSlot.closesAt
      ? ` · ${firstSlot.opensAt}–${firstSlot.closesAt}`
      : '';
  return `${labels}${range}`;
}
