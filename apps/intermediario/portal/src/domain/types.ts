export type SerestaModality = 'local' | 'intermediaria' | 'seresta';

export type AvatarPose =
  | 'saludo'
  | 'explicando'
  | 'pensando'
  | 'feliz'
  | 'trabajando'
  | 'error'
  | 'celebracion';

export type BusinessType =
  | 'barberia'
  | 'peluqueria'
  | 'unas'
  | 'estetica'
  | 'odontologia'
  | 'consultorio'
  | 'otro';

export type Weekday =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export interface StaffLabel {
  singular: string;
  plural: string;
}

export interface SuggestedServiceTemplate {
  id: string;
  name: string;
  aliases: readonly string[];
  durationMinutes: number;
  suggestedPriceCop: number;
}

export interface BusinessProfileCatalog {
  type: BusinessType;
  displayName: string;
  staffLabel: StaffLabel;
  staffEmoji: string;
  serviceEmoji: string;
  suggestedServices: readonly SuggestedServiceTemplate[];
}

export interface ModalityCatalogEntry {
  id: SerestaModality;
  name: string;
  tagline: string;
  availability: 'available' | 'foundation-ready';
  idealFor: string;
  highlights: readonly string[];
  portalCapabilities: readonly string[];
}

export interface PublicCatalogPayload {
  modalities: readonly ModalityCatalogEntry[];
  businessTypes: readonly BusinessType[];
  profiles: readonly BusinessProfileCatalog[];
}

export interface ModalityEnrollment {
  modality: SerestaModality;
  status: 'exploring' | 'onboarding' | 'active' | 'paused' | 'waitlist';
  planCode: string;
  metadata: Record<string, unknown>;
  updatedAt: string;
}

export interface OwnerProfile {
  ownerId: string;
  email: string;
  displayName: string;
  phoneE164?: string;
  preferredModality: SerestaModality;
  enrollments: ModalityEnrollment[];
  createdAt: string;
}

export interface HoursIntervalDraft {
  abreA: string;
  cierraA: string;
}

export interface ServiceDraft {
  id: string;
  nombre: string;
  descripcion?: string;
  aliasesText: string;
  precio: number;
  duracionMinutos: number;
  activo: boolean;
}

export interface StaffMemberDraft {
  id: string;
  nombre: string;
  activo: boolean;
  email?: string;
  calendarId?: string;
}

export interface ClosureDraft {
  fecha: string;
  motivo?: string;
}

export interface BusinessDraftModel {
  businessId?: string;
  city: string;
  routingCode: string;
  active: boolean;
  nombre: string;
  tipoNegocio: BusinessType;
  etiquetaProfesional: StaffLabel;
  intervaloAgendaMinutos: number;
  anticipacionMinimaMinutos: number;
  maximoDiasAnticipacion: number;
  servicios: ServiceDraft[];
  barberos: StaffMemberDraft[];
  horariosAtencion: Record<Weekday, HoursIntervalDraft[]>;
  cierres: ClosureDraft[];
}

export interface PortalBusinessView {
  businessId: string;
  routingCode: string;
  city: string;
  active: boolean;
  business: {
    businessId: string;
    name: string;
    businessType?: BusinessType;
    staffLabel?: StaffLabel;
    timezone: string;
    whatsappNumber: string;
    googleCalendarId: string;
    services: Array<{
      id: string;
      name: string;
      description?: string;
      aliases?: string[];
      price: number;
      durationMinutes: number;
      active: boolean;
    }>;
    businessHours?: Partial<
      Record<Weekday, Array<{ opensAt: string; closesAt: string }>>
    >;
    closures?: Array<{ date: string; reason?: string }>;
    bookingPolicy?: {
      minimumNoticeMinutes?: number;
      maxDaysAhead?: number;
      appointmentIntervalMinutes?: number;
    };
    barbers?: Array<{
      id: string;
      name: string;
      active: boolean;
      shareEmail?: string;
      googleCalendarId?: string;
    }>;
  };
  effectiveStaffLabel: StaffLabel;
  effectiveBusinessType: BusinessType;
  whatsappShareLink: string;
  whatsappPrefilledText: string;
  integrations: {
    businessConfigured: boolean;
    activeStaffCount: number;
    activeServicesCount: number;
    whatsappRoutingReady: boolean;
    googleCalendarStatus: 'not-connected' | 'connected' | 'attention-required';
    planStatus: 'pilot-starter' | 'active' | 'limit-reached';
  };
  updatedAt: string;
}
