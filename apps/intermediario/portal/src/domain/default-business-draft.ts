import type {
  BusinessDraftModel,
  BusinessProfileCatalog,
  HoursIntervalDraft,
  PortalBusinessView,
  Weekday,
} from './types';

export const WEEKDAYS_META: ReadonlyArray<{ key: Weekday; label: string }> = [
  { key: 'monday', label: 'Lunes' },
  { key: 'tuesday', label: 'Martes' },
  { key: 'wednesday', label: 'Miércoles' },
  { key: 'thursday', label: 'Jueves' },
  { key: 'friday', label: 'Viernes' },
  { key: 'saturday', label: 'Sábado' },
  { key: 'sunday', label: 'Domingo' },
];

export const createDefaultWeeklyHours = (): Record<
  Weekday,
  HoursIntervalDraft[]
> => ({
  monday: [
    { abreA: '09:00', cierraA: '12:30' },
    { abreA: '14:00', cierraA: '19:00' },
  ],
  tuesday: [
    { abreA: '09:00', cierraA: '12:30' },
    { abreA: '14:00', cierraA: '19:00' },
  ],
  wednesday: [
    { abreA: '09:00', cierraA: '12:30' },
    { abreA: '14:00', cierraA: '19:00' },
  ],
  thursday: [
    { abreA: '09:00', cierraA: '12:30' },
    { abreA: '14:00', cierraA: '19:00' },
  ],
  friday: [
    { abreA: '09:00', cierraA: '12:30' },
    { abreA: '14:00', cierraA: '19:30' },
  ],
  saturday: [{ abreA: '09:00', cierraA: '18:00' }],
  sunday: [],
});

export const createDraftFromProfile = (
  profile: BusinessProfileCatalog,
): BusinessDraftModel => ({
  city: 'Bogotá',
  routingCode: '',
  active: true,
  nombre: '',
  tipoNegocio: profile.type,
  etiquetaProfesional: {
    singular: profile.staffLabel.singular,
    plural: profile.staffLabel.plural,
  },
  intervaloAgendaMinutos: 30,
  anticipacionMinimaMinutos: 30,
  maximoDiasAnticipacion: 30,
  servicios: profile.suggestedServices.map((srv) => ({
    id: srv.id,
    nombre: srv.name,
    aliasesText: srv.aliases.join(', '),
    precio: srv.suggestedPriceCop,
    duracionMinutos: srv.durationMinutes,
    activo: true,
  })),
  barberos: [
    {
      id: 'prof-principal',
      nombre: '',
      activo: true,
      email: '',
    },
  ],
  horariosAtencion: createDefaultWeeklyHours(),
  cierres: [],
});

export const draftFromPortalBusinessView = (
  view: PortalBusinessView,
): BusinessDraftModel => {
  const hours = createDefaultWeeklyHours();
  for (const { key } of WEEKDAYS_META) {
    const daySlots = view.business.businessHours?.[key] ?? [];
    hours[key] = daySlots.map((slot) => ({
      abreA: slot.opensAt,
      cierraA: slot.closesAt,
    }));
  }

  return {
    businessId: view.businessId,
    city: view.city,
    routingCode: view.routingCode,
    active: view.active,
    nombre: view.business.name,
    tipoNegocio: view.effectiveBusinessType,
    etiquetaProfesional: {
      singular: view.effectiveStaffLabel.singular,
      plural: view.effectiveStaffLabel.plural,
    },
    intervaloAgendaMinutos:
      view.business.bookingPolicy?.appointmentIntervalMinutes ?? 30,
    anticipacionMinimaMinutos:
      view.business.bookingPolicy?.minimumNoticeMinutes ?? 30,
    maximoDiasAnticipacion: view.business.bookingPolicy?.maxDaysAhead ?? 30,
    servicios: view.business.services.map((srv) => ({
      id: srv.id,
      nombre: srv.name,
      ...(srv.description ? { descripcion: srv.description } : {}),
      aliasesText: (srv.aliases ?? []).join(', '),
      precio: srv.price,
      duracionMinutos: srv.durationMinutes,
      activo: srv.active,
    })),
    barberos: (view.business.barbers ?? []).map((member) => ({
      id: member.id,
      nombre: member.name,
      activo: member.active,
      email: member.shareEmail ?? '',
      ...(member.googleCalendarId ? { calendarId: member.googleCalendarId } : {}),
    })),
    horariosAtencion: hours,
    cierres: (view.business.closures ?? []).map((c) => ({
      fecha: c.date,
      ...(c.reason ? { motivo: c.reason } : {}),
    })),
  };
};

export const serializeDraftToExternalConfig = (
  draft: BusinessDraftModel,
): Record<string, unknown> => {
  const horariosAtencion: Record<string, HoursIntervalDraft[]> = {};
  for (const { key } of WEEKDAYS_META) {
    if (draft.horariosAtencion[key].length > 0) {
      horariosAtencion[key] = draft.horariosAtencion[key];
    }
  }

  return {
    ...(draft.businessId ? { businessId: draft.businessId } : {}),
    nombre: draft.nombre.trim(),
    tipoNegocio: draft.tipoNegocio,
    etiquetaProfesional: {
      singular: draft.etiquetaProfesional.singular.trim(),
      plural: draft.etiquetaProfesional.plural.trim(),
    },
    zonaHoraria: 'America/Bogota',
    politicaReservas: {
      intervaloAgendaMinutos: Number(draft.intervaloAgendaMinutos),
      anticipacionMinimaMinutos: Number(draft.anticipacionMinimaMinutos),
      maximoDiasAnticipacion: Number(draft.maximoDiasAnticipacion),
    },
    servicios: draft.servicios.map((srv, idx) => {
      const aliases = srv.aliasesText
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
      const fallbackId =
        srv.id.trim() ||
        srv.nombre
          .toLowerCase()
          .normalize('NFD')
          .replace(/\p{Diacritic}/gu, '')
          .replace(/[^a-z0-9]+/gu, '-')
          .replace(/^-|-$/gu, '') ||
        `servicio-${idx + 1}`;
      return {
        id: fallbackId,
        nombre: srv.nombre.trim(),
        ...(srv.descripcion?.trim()
          ? { descripcion: srv.descripcion.trim() }
          : {}),
        ...(aliases.length > 0 ? { aliases } : {}),
        precio: Number(srv.precio),
        duracionMinutos: Number(srv.duracionMinutos),
        activo: srv.activo,
      };
    }),
    barberos: draft.barberos
      .filter((b) => b.nombre.trim().length > 0)
      .map((b, idx) => {
        const id =
          b.id.trim() ||
          b.nombre
            .toLowerCase()
            .normalize('NFD')
            .replace(/\p{Diacritic}/gu, '')
            .replace(/[^a-z0-9]+/gu, '-')
            .replace(/^-|-$/gu, '') ||
          `prof-${idx + 1}`;
        return {
          id,
          nombre: b.nombre.trim(),
          activo: b.activo,
          ...(b.email?.trim() ? { email: b.email.trim() } : {}),
          ...(b.calendarId?.trim() ? { calendarId: b.calendarId.trim() } : {}),
        };
      }),
    horariosAtencion,
    ...(draft.cierres.length > 0
      ? {
          cierres: draft.cierres.map((c) => ({
            fecha: c.fecha,
            ...(c.motivo?.trim() ? { motivo: c.motivo.trim() } : {}),
          })),
        }
      : {}),
  };
};
