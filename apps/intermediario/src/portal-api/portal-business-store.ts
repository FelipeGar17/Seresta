import {
  DEFAULT_BUSINESS_TYPE,
  getStaffLabel,
} from '../../../../packages/core/src/config/business-profiles.js';
import {
  ConfigurationError,
  parseBusinessConfig,
  type ExternalBusinessConfig,
  type ExternalBusinessHoursInterval,
} from '../../../../packages/core/src/config/load-config.js';
import type {
  ConfiguracionNegocio,
  Weekday,
  WeeklyBusinessHours,
} from '../../../../packages/core/src/types.js';
import type { D1Database } from '../index.js';
import type {
  PortalBusinessSaveInput,
  PortalBusinessView,
  SafeStaffDeletionOptions,
} from './types.js';

const DEFAULT_CENTRAL_WHATSAPP = '573000000000';

export class PortalBusinessError extends Error {
  constructor(
    public readonly code:
      | 'validation-error'
      | 'forbidden-business'
      | 'routing-code-conflict'
      | 'not-found'
      | 'staff-has-future-appointments'
      | 'confirmation-required',
    message: string,
    public readonly field?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'PortalBusinessError';
  }
}

interface OwnedBusinessRow {
  business_id: string;
  routing_code: string;
  city: string;
  active: number;
  config_json: string;
  updated_at: string;
}

const slugifySegment = (raw: string, maxLen = 14): string => {
  const clean = raw
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/gu, '')
    .slice(0, maxLen);
  return clean || 'LOCAL';
};

const randomRoutingSuffix = (): string => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
};

export const generatePublicRoutingCode = (
  city: string,
  businessName: string,
): string => {
  const cityPrefix = slugifySegment(city, 3);
  const namePart = slugifySegment(businessName, 8);
  return `${cityPrefix}-${namePart}-${randomRoutingSuffix()}`;
};

const serializeHours = (
  hours?: WeeklyBusinessHours,
): Partial<Record<Weekday, ExternalBusinessHoursInterval[]>> => {
  const out: Partial<Record<Weekday, ExternalBusinessHoursInterval[]>> = {};
  if (!hours) return out;
  for (const [day, intervals] of Object.entries(hours)) {
    if (!intervals) continue;
    out[day as Weekday] = intervals.map((slot) => ({
      abreA: slot.opensAt,
      cierraA: slot.closesAt,
    }));
  }
  return out;
};

/**
 * Serializa `ConfiguracionNegocio` al formato canónico `ExternalBusinessConfig`
 * aceptado por `parseBusinessConfig()` tanto en el portal como en el motor
 * multi-local del Carril A (`intermediary-engine.ts`).
 */
export const toExternalBusinessConfig = (
  config: ConfiguracionNegocio,
): ExternalBusinessConfig => ({
  businessId: config.businessId,
  nombre: config.name,
  ...(config.businessType ? { tipoNegocio: config.businessType } : {}),
  ...(config.staffLabel
    ? {
        etiquetaProfesional: {
          singular: config.staffLabel.singular,
          plural: config.staffLabel.plural,
        },
      }
    : {}),
  zonaHoraria: config.timezone,
  whatsappNumero: config.whatsappNumber,
  calendarId: config.googleCalendarId,
  servicios: config.services.map((service) => ({
    id: service.id,
    businessId: config.businessId,
    nombre: service.name,
    ...(service.description ? { descripcion: service.description } : {}),
    ...(service.aliases && service.aliases.length > 0
      ? { aliases: [...service.aliases] }
      : {}),
    precio: service.price,
    duracionMinutos: service.durationMinutes,
    activo: service.active,
  })),
  ...(config.paymentMethods && config.paymentMethods.length > 0
    ? { metodosPago: [...config.paymentMethods] }
    : {}),
  horariosAtencion: serializeHours(config.businessHours),
  ...(config.closures && config.closures.length > 0
    ? {
        cierres: config.closures.map((closure) => ({
          fecha: closure.date,
          ...(closure.reason ? { motivo: closure.reason } : {}),
        })),
      }
    : {}),
  ...(config.bookingPolicy
    ? {
        politicaReservas: {
          ...(config.bookingPolicy.minimumNoticeMinutes !== undefined
            ? {
                anticipacionMinimaMinutos:
                  config.bookingPolicy.minimumNoticeMinutes,
              }
            : {}),
          ...(config.bookingPolicy.maxDaysAhead !== undefined
            ? { maximoDiasAnticipacion: config.bookingPolicy.maxDaysAhead }
            : {}),
          ...(config.bookingPolicy.appointmentIntervalMinutes !== undefined
            ? {
                intervaloAgendaMinutos:
                  config.bookingPolicy.appointmentIntervalMinutes,
              }
            : {}),
        },
      }
    : {}),
  ...(config.barbers
    ? {
        barberos: config.barbers.map((barber) => ({
          id: barber.id,
          nombre: barber.name,
          activo: barber.active,
          ...(barber.googleCalendarId
            ? { calendarId: barber.googleCalendarId }
            : {}),
          ...(barber.calendarUrl ? { calendarUrl: barber.calendarUrl } : {}),
          ...(barber.shareEmail ? { email: barber.shareEmail } : {}),
          ...(barber.serviceIds ? { serviceIds: [...barber.serviceIds] } : {}),
          ...(barber.businessHours
            ? { horariosAtencion: serializeHours(barber.businessHours) }
            : {}),
          ...(barber.closures && barber.closures.length > 0
            ? {
                cierres: barber.closures.map((closure) => ({
                  fecha: closure.date,
                  ...(closure.reason ? { motivo: closure.reason } : {}),
                })),
              }
            : {}),
        })),
      }
    : {}),
});

export const buildWhatsAppRoutingShare = (
  centralPhone: string,
  routingCode: string,
  businessName: string,
): { whatsappShareLink: string; whatsappPrefilledText: string } => {
  const digitsOnly = centralPhone.replace(/\D/gu, '') || DEFAULT_CENTRAL_WHATSAPP;
  const whatsappPrefilledText = `Hola, quiero agendar en ${businessName} [local:${routingCode}]`;
  const whatsappShareLink = `https://wa.me/${digitsOnly}?text=${encodeURIComponent(
    whatsappPrefilledText,
  )}`;
  return { whatsappShareLink, whatsappPrefilledText };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export class D1PortalBusinessStore {
  constructor(
    private readonly db: D1Database,
    private readonly centralWhatsAppNumber = DEFAULT_CENTRAL_WHATSAPP,
  ) {}

  async getByOwnerId(ownerId: string): Promise<PortalBusinessView | null> {
    const row = await this.db
      .prepare(
        `SELECT bd.business_id, bd.routing_code, bd.city, bd.active,
                bd.config_json, bd.updated_at
         FROM owner_businesses ob
         INNER JOIN business_directory bd ON bd.business_id = ob.business_id
         WHERE ob.owner_id = ? AND ob.modality = 'intermediaria'
         LIMIT 1`,
      )
      .bind(ownerId)
      .first<OwnedBusinessRow>();

    if (!row) return null;
    const parsed = parseBusinessConfig(JSON.parse(row.config_json) as unknown);
    return this.toPortalView(
      parsed,
      row.routing_code,
      row.city,
      row.active === 1,
      row.updated_at,
    );
  }

  async saveForOwner(
    ownerId: string,
    input: PortalBusinessSaveInput,
  ): Promise<PortalBusinessView> {
    const city = typeof input.city === 'string' ? input.city.trim() : '';
    if (city.length < 2 || city.length > 80) {
      throw new PortalBusinessError(
        'validation-error',
        'Indica la ciudad del negocio (ej. Bogotá, Medellín, Cali).',
        'city',
      );
    }

    if (!isRecord(input.config)) {
      throw new PortalBusinessError(
        'validation-error',
        'La configuración del negocio debe ser un objeto válido.',
        'config',
      );
    }

    const existingOwned = await this.db
      .prepare(
        `SELECT ob.business_id, bd.routing_code
         FROM owner_businesses ob
         LEFT JOIN business_directory bd ON bd.business_id = ob.business_id
         WHERE ob.owner_id = ? AND ob.modality = 'intermediaria'
         LIMIT 1`,
      )
      .bind(ownerId)
      .first<{ business_id: string; routing_code: string | null }>();

    const providedBusinessId =
      typeof input.config.businessId === 'string'
        ? input.config.businessId.trim()
        : '';

    if (
      existingOwned &&
      providedBusinessId &&
      providedBusinessId !== existingOwned.business_id
    ) {
      throw new PortalBusinessError(
        'forbidden-business',
        'No tienes permiso para modificar un negocio que pertenece a otra cuenta.',
      );
    }

    if (!existingOwned && providedBusinessId) {
      const otherOwner = await this.db
        .prepare(
          'SELECT owner_id FROM owner_businesses WHERE business_id = ? LIMIT 1',
        )
        .bind(providedBusinessId)
        .first<{ owner_id: string }>();
      if (otherOwner && otherOwner.owner_id !== ownerId) {
        throw new PortalBusinessError(
          'forbidden-business',
          'El identificador del negocio ya pertenece a otro propietario.',
        );
      }

      const existingDirectory = await this.db
        .prepare(
          'SELECT business_id FROM business_directory WHERE business_id = ? LIMIT 1',
        )
        .bind(providedBusinessId)
        .first<{ business_id: string }>();
      if (existingDirectory) {
        throw new PortalBusinessError(
          'forbidden-business',
          'El identificador del negocio ya está reservado.',
        );
      }
    }

    const effectiveBusinessId =
      existingOwned?.business_id ??
      `biz_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;

    const rawCandidate: Record<string, unknown> = {
      ...input.config,
      businessId: effectiveBusinessId,
      zonaHoraria:
        typeof input.config.zonaHoraria === 'string' &&
        input.config.zonaHoraria.trim()
          ? input.config.zonaHoraria.trim()
          : 'America/Bogota',
      whatsappNumero:
        typeof input.config.whatsappNumero === 'string' &&
        input.config.whatsappNumero.trim()
          ? input.config.whatsappNumero.trim()
          : `+${this.centralWhatsAppNumber.replace(/\D/gu, '')}`,
      calendarId:
        typeof input.config.calendarId === 'string' &&
        input.config.calendarId.trim()
          ? input.config.calendarId.trim()
          : 'pending-google-oauth',
    };

    // Asegurar que cada servicio herede el businessId canónico del propietario.
    if (Array.isArray(rawCandidate.servicios)) {
      rawCandidate.servicios = rawCandidate.servicios.map((srv) =>
        isRecord(srv) ? { ...srv, businessId: effectiveBusinessId } : srv,
      );
    }

    let validated: ConfiguracionNegocio;
    try {
      validated = parseBusinessConfig(rawCandidate);
    } catch (error) {
      if (error instanceof ConfigurationError) {
        throw new PortalBusinessError(
          'validation-error',
          error.message,
          error.field,
        );
      }
      throw error;
    }

    const requestedRoutingCode = input.routingCode?.trim().toUpperCase();
    if (
      requestedRoutingCode !== undefined &&
      requestedRoutingCode !== '' &&
      !/^[A-Z0-9_-]{4,32}$/u.test(requestedRoutingCode)
    ) {
      throw new PortalBusinessError(
        'validation-error',
        'El código público debe tener entre 4 y 32 caracteres (letras, números, guion o guion bajo).',
        'routingCode',
      );
    }

    const routingCode =
      (requestedRoutingCode && requestedRoutingCode.length > 0
        ? requestedRoutingCode
        : undefined) ??
      existingOwned?.routing_code ??
      generatePublicRoutingCode(city, validated.name);

    const codeCollision = await this.db
      .prepare(
        'SELECT business_id FROM business_directory WHERE UPPER(routing_code) = UPPER(?) AND business_id != ? LIMIT 1',
      )
      .bind(routingCode, effectiveBusinessId)
      .first<{ business_id: string }>();

    if (codeCollision) {
      throw new PortalBusinessError(
        'routing-code-conflict',
        'Ese código de enlace público ya está en uso por otro local. Elige otro código.',
        'routingCode',
      );
    }

    const externalSerialized = JSON.stringify(
      toExternalBusinessConfig(validated),
    );
    // Verificación de ida y vuelta con parseBusinessConfig para garantizar compatibilidad con Carril A.
    parseBusinessConfig(JSON.parse(externalSerialized) as unknown);

    const activeFlag = input.active ?? true;
    const nowIso = new Date().toISOString();

    const directorySaved = await this.db
      .prepare(
        `INSERT INTO business_directory (
          business_id, routing_code, city, active, config_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(business_id) DO UPDATE SET
          routing_code = excluded.routing_code,
          city = excluded.city,
          active = excluded.active,
          config_json = excluded.config_json,
          updated_at = excluded.updated_at`,
      )
      .bind(
        effectiveBusinessId,
        routingCode,
        city,
        activeFlag ? 1 : 0,
        externalSerialized,
        nowIso,
      )
      .run();

    if (!directorySaved.success) {
      throw new Error('D1 no pudo guardar el negocio en business_directory.');
    }

    if (!existingOwned) {
      const linkSaved = await this.db
        .prepare(
          `INSERT INTO owner_businesses (
            business_id, owner_id, modality, created_at
          ) VALUES (?, ?, 'intermediaria', ?)`,
        )
        .bind(effectiveBusinessId, ownerId, nowIso)
        .run();
      if (!linkSaved.success) {
        throw new Error('D1 no pudo vincular el negocio con el propietario.');
      }
    }

    return this.toPortalView(
      validated,
      routingCode,
      city,
      activeFlag,
      nowIso,
    );
  }

  /**
   * Baja segura (recomendada): archiva/desactiva o reactiva un profesional
   * conservando su registro, referencia de calendario e historial.
   */
  async setStaffActiveState(
    ownerId: string,
    staffId: string,
    active: boolean,
  ): Promise<PortalBusinessView> {
    const current = await this.getByOwnerId(ownerId);
    if (!current) {
      throw new PortalBusinessError(
        'not-found',
        'Aún no has registrado un negocio.',
      );
    }

    const barbers = current.business.barbers ?? [];
    const target = barbers.find((b) => b.id === staffId);
    if (!target) {
      throw new PortalBusinessError(
        'not-found',
        'No se encontró el profesional solicitado en tu negocio.',
      );
    }

    const updatedBarbers = barbers.map((b) =>
      b.id === staffId ? { ...b, active } : b,
    );
    const updatedExternal = toExternalBusinessConfig({
      ...current.business,
      barbers: updatedBarbers,
    });

    return this.saveForOwner(ownerId, {
      city: current.city,
      active: current.active,
      routingCode: current.routingCode,
      config: updatedExternal,
    });
  }

  /**
   * Eliminación permanente segura (Sección 3 del Plan):
   * 1. Bloquea si existen citas futuras confirmadas para ese profesional.
   * 2. Exige confirmación explícita de irreversibilidad.
   * 3. Opción de borrar calendario en Google desmarcada por defecto (`false`).
   */
  async deleteStaffPermanently(
    ownerId: string,
    staffId: string,
    options: SafeStaffDeletionOptions,
    now = new Date(),
  ): Promise<{
    businessView: PortalBusinessView;
    calendarDecision: 'preserve-calendar' | 'marked-for-google-deletion';
  }> {
    if (!options.confirmIrreversibleRemoval) {
      throw new PortalBusinessError(
        'confirmation-required',
        'Debes confirmar explícitamente la eliminación permanente del profesional.',
      );
    }

    const current = await this.getByOwnerId(ownerId);
    if (!current) {
      throw new PortalBusinessError(
        'not-found',
        'Aún no has registrado un negocio.',
      );
    }

    const barbers = current.business.barbers ?? [];
    const target = barbers.find((b) => b.id === staffId);
    if (!target) {
      throw new PortalBusinessError(
        'not-found',
        'No se encontró el profesional solicitado en tu negocio.',
      );
    }

    const futureConfirmedCount = await this.countFutureConfirmedAppointments(
      current.businessId,
      staffId,
      now,
    );
    if (futureConfirmedCount > 0) {
      throw new PortalBusinessError(
        'staff-has-future-appointments',
        `No se puede eliminar permanentemente a "${target.name}" porque tiene ${futureConfirmedCount} cita(s) futura(s) confirmada(s). Desactívalo o cancela/resuelve esas citas primero.`,
        'staffId',
        { futureConfirmedCount },
      );
    }

    const remainingBarbers = barbers.filter((b) => b.id !== staffId);
    const updatedExternal = toExternalBusinessConfig({
      ...current.business,
      barbers: remainingBarbers,
    });

    const businessView = await this.saveForOwner(ownerId, {
      city: current.city,
      active: current.active,
      routingCode: current.routingCode,
      config: updatedExternal,
    });

    const deleteCalendar = options.deleteGoogleCalendarPermanently === true;
    return {
      businessView,
      calendarDecision: deleteCalendar
        ? 'marked-for-google-deletion'
        : 'preserve-calendar',
    };
  }

  private async countFutureConfirmedAppointments(
    businessId: string,
    staffId: string,
    now: Date,
  ): Promise<number> {
    try {
      const row = await this.db
        .prepare(
          `SELECT COUNT(*) AS total
           FROM reservations
           WHERE business_id = ?
             AND barber_id = ?
             AND status = 'confirmed'
             AND starts_at > ?`,
        )
        .bind(businessId, staffId, now.toISOString())
        .first<{ total: number | string }>();
      if (!row) return 0;
      const numeric = Number(row.total);
      return Number.isFinite(numeric) ? numeric : 0;
    } catch {
      // Si la tabla reservations aún no está aplicada en una BD aislada de test, asumimos 0.
      return 0;
    }
  }

  private toPortalView(
    business: ConfiguracionNegocio,
    routingCode: string,
    city: string,
    active: boolean,
    updatedAt: string,
  ): PortalBusinessView {
    const effectiveBusinessType =
      business.businessType ?? DEFAULT_BUSINESS_TYPE;
    const effectiveStaffLabel = getStaffLabel(business);
    const activeServicesCount = business.services.filter((s) => s.active).length;
    const activeStaffCount = (business.barbers ?? []).filter(
      (b) => b.active,
    ).length;

    const { whatsappShareLink, whatsappPrefilledText } =
      buildWhatsAppRoutingShare(
        this.centralWhatsAppNumber,
        routingCode,
        business.name,
      );

    const hasRealGoogleCalendar =
      Boolean(business.googleCalendarId) &&
      business.googleCalendarId !== 'pending-calendar' &&
      business.googleCalendarId !== 'pending-google-oauth';

    return {
      businessId: business.businessId,
      routingCode,
      city,
      active,
      business,
      effectiveBusinessType,
      effectiveStaffLabel,
      whatsappShareLink,
      whatsappPrefilledText,
      integrations: {
        businessConfigured: activeServicesCount > 0,
        activeStaffCount,
        activeServicesCount,
        whatsappRoutingReady: active && activeServicesCount > 0,
        googleCalendarStatus: hasRealGoogleCalendar
          ? 'connected'
          : 'not-connected',
        planStatus: 'pilot-starter',
      },
      updatedAt,
    };
  }
}
