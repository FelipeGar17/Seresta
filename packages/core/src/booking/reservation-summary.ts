import type {
  ConfiguracionNegocio,
  ReservationData,
  Service,
} from '../types.js';
import {
  capitalizeStaffLabel,
  getBusinessProfile,
  getStaffLabel,
} from '../config/business-profiles.js';
import {
  combineDateAndTime,
  formatBusinessDate,
  formatBusinessTime,
} from '../time/business-time.js';
import { getServicesForBarber } from './barber-policy.js';
import { validateService } from './service-validator.js';

export interface ReservationSummary {
  service: Service;
  barberName?: string;
  staffLabel?: string;
  staffEmoji?: string;
  serviceEmoji?: string;
  customerName: string;
  startsAt: Date;
  endsAt: Date;
}

export const formatDuration = (minutes: number): string =>
  minutes === 1 ? '1 minuto' : `${minutes} minutos`;

export const formatPrice = (price: number): string =>
  `$${new Intl.NumberFormat('es-CO', {
    maximumFractionDigits: 2,
  }).format(price)} COP`;

export function buildReservationSummary(
  business: ConfiguracionNegocio,
  data: ReservationData,
): ReservationSummary | undefined {
  if (!data.serviceId || !data.customerName?.trim()) return undefined;
  if (!data.requestedDate || !data.requestedTime) return undefined;
  if (Number.isNaN(data.requestedDate.getTime())) return undefined;

  const serviceBusiness = data.barberId
    ? {
        ...business,
        services: getServicesForBarber(business, data.barberId),
      }
    : business;
  const serviceResult = validateService(serviceBusiness, data.serviceId);
  if (!serviceResult.valid) return undefined;

  const startsAt = combineDateAndTime(
    data.requestedDate,
    data.requestedTime,
    business.timezone,
  );
  if (!startsAt) return undefined;
  const barberName = data.barberId
    ? business.barbers?.find((barber) => barber.id === data.barberId)?.name
    : undefined;
  const profile = getBusinessProfile(business.businessType);
  const staffLabel = capitalizeStaffLabel(getStaffLabel(business).singular);

  return {
    service: serviceResult.value,
    ...(barberName
      ? {
          barberName,
          staffLabel,
          staffEmoji: profile.staffEmoji,
        }
      : {}),
    serviceEmoji: profile.serviceEmoji,
    customerName: data.customerName.trim(),
    startsAt,
    endsAt: new Date(
      startsAt.getTime() +
        serviceResult.value.durationMinutes * 60 * 1000,
    ),
  };
}

export function formatReservationSummary(
  summary: ReservationSummary,
  timeZone: string,
): string {
  const serviceEmoji = summary.serviceEmoji ?? '✂️';
  const staffEmoji = summary.staffEmoji ?? '💈';
  const staffLabel = summary.staffLabel ?? 'Barbero';
  return [
    '📝 *Resumen de tu cita*',
    '',
    `• ${serviceEmoji} Servicio: ${summary.service.name}`,
    ...(summary.barberName
      ? [`• ${staffEmoji} ${staffLabel}: ${summary.barberName}`]
      : []),
    `• 📅 Fecha: ${formatBusinessDate(summary.startsAt, timeZone)}`,
    `• 🕒 Hora: ${formatBusinessTime(summary.startsAt, timeZone)}`,
    `• 👤 Nombre: ${summary.customerName}`,
    `• ⏱️ Duración: ${formatDuration(summary.service.durationMinutes)}`,
    `• 💰 Precio: ${formatPrice(summary.service.price)}`,
    '',
    '¿Confirmas la solicitud?',
    'Responde *Sí, confirmar*, *Cambiar algún dato* o *Cancelar*.',
  ].join('\n');
}
