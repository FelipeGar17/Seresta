import type {
  BusinessType,
  ConfiguracionNegocio,
  StaffLabel,
} from '../../../../packages/core/src/types.js';
import type { D1Database } from '../index.js';

export type SerestaModality = 'local' | 'intermediaria' | 'seresta';

export type ModalityEnrollmentStatus =
  | 'exploring'
  | 'onboarding'
  | 'active'
  | 'paused'
  | 'waitlist';

export interface PortalEnv {
  DB: D1Database;
  PORTAL_SESSION_SECRET: string;
  PORTAL_BASE_URL?: string;
  API_BASE_URL?: string;
  // Número público opcional para construir enlaces wa.me en vista previa/piloto.
  CENTRAL_WHATSAPP_PUBLIC_NUMBER?: string;
}

export interface ModalityEnrollment {
  modality: SerestaModality;
  status: ModalityEnrollmentStatus;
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

export interface IntegrationStatusSummary {
  businessConfigured: boolean;
  activeStaffCount: number;
  activeServicesCount: number;
  whatsappRoutingReady: boolean;
  googleCalendarStatus: 'not-connected' | 'connected' | 'attention-required';
  planStatus: 'pilot-starter' | 'active' | 'limit-reached';
}

export interface PortalBusinessView {
  businessId: string;
  routingCode: string;
  city: string;
  active: boolean;
  business: ConfiguracionNegocio;
  effectiveStaffLabel: StaffLabel;
  effectiveBusinessType: BusinessType;
  whatsappShareLink: string;
  whatsappPrefilledText: string;
  integrations: IntegrationStatusSummary;
  updatedAt: string;
}

export interface PortalBusinessSaveInput {
  city: string;
  active?: boolean;
  routingCode?: string;
  config: unknown;
}

export interface SafeStaffDeletionOptions {
  /**
   * Decisión explícita sobre el calendario secundario en Google (Fase 4).
   * En Fase 3 se valida que venga desmarcada por defecto y nunca ejecuta
   * borrados silenciosos.
   */
  deleteGoogleCalendarPermanently?: boolean;
  confirmIrreversibleRemoval: boolean;
}
