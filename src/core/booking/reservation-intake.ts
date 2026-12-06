import type {
  ConfiguracionNegocio,
  Identifier,
  ReservationData,
} from '../types.js';
import { assertValidatedBusinessConfig } from '../../config/load-config.js';
import {
  analyzeMessageWithCatalog,
  type MessageAnalysis,
  type MessageAnalysisOptions,
} from '../nlp/message-analysis.js';
import { toServiceCatalog } from '../nlp/service-catalog.js';
import {
  resolveServiceMatch,
  type ServiceResolution,
} from './service-resolution.js';
import { combineDateAndTime } from '../time/business-time.js';

export interface ReservationIntake {
  analysis: MessageAnalysis;
  serviceResolution?: ServiceResolution;
  // Primer fragmento de la reserva: solo lleva serviceId cuando la
  // coincidencia del NLP se resolvió contra la configuración canónica.
  data: ReservationData;
}

export interface ReservationIntakeOptions extends MessageAnalysisOptions {
  serviceIds?: readonly Identifier[];
}

/**
 * Primer paso del flujo de reserva: analiza el mensaje y resuelve el servicio
 * contra la configuración del negocio.
 *
 * No completa fecha/hora ni confirma la reserva. Si la coincidencia es
 * ambigua, inexistente, inactiva o de otro negocio, `data.serviceId` queda
 * vacío: el flujo conversacional deberá preguntar o rechazar, nunca elegir.
 */
export function analyzeReservationMessage(
  message: string,
  business: ConfiguracionNegocio,
  options: ReservationIntakeOptions = {},
): ReservationIntake {
  assertValidatedBusinessConfig(business);
  const allowedIds =
    options.serviceIds === undefined ? undefined : new Set(options.serviceIds);
  const catalog = toServiceCatalog(
    business.services.filter(
      (service) => allowedIds === undefined || allowedIds.has(service.id),
    ),
  );
  const analysis = analyzeMessageWithCatalog(
    message,
    catalog.length > 0 ? catalog : undefined,
    { ...options, timeZone: options.timeZone ?? business.timezone },
  );
  const serviceResolution = analysis.entities.serviceMatch
    ? resolveServiceMatch(analysis.entities.serviceMatch, business)
    : undefined;

  const data: ReservationData = {};
  if (serviceResolution?.status === 'resolved') {
    data.serviceId = serviceResolution.service.id;
  }
  if (analysis.entities.date) {
    data.requestedDate = analysis.entities.date;
  }
  if (analysis.entities.customerName) {
    data.customerName = analysis.entities.customerName;
  }
  if (analysis.entities.time) {
    data.requestedTime = analysis.entities.time;
  } else if (analysis.entities.ambiguousTime) {
    data.ambiguousTime = analysis.entities.ambiguousTime;
  }
  if (!analysis.entities.time && analysis.entities.timeOfDay) {
    data.requestedTimeOfDay = analysis.entities.timeOfDay;
  }

  if (data.requestedDate && data.requestedTime) {
    const startsAt = combineDateAndTime(
      data.requestedDate,
      data.requestedTime,
      business.timezone,
    );
    if (startsAt) {
      data.startsAt = startsAt;
    }
  }

  return { analysis, serviceResolution, data };
}
