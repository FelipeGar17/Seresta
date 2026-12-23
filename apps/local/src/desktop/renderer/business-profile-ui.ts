/**
 * Adaptador de la UI sobre el catálogo canónico del Núcleo.
 *
 * Los tipos de negocio, etiquetas del equipo y servicios sugeridos viven en
 * `packages/core/src/config/business-profiles.ts`. Aquí solo se traducen a la
 * forma que consumen los componentes del renderer (por ejemplo, `price` en
 * lugar de `suggestedPriceCop`); no duplicar datos del catálogo.
 */
import {
  BUSINESS_PROFILES,
  BUSINESS_TYPES,
  capitalizeStaffLabel,
  getStaffLabel,
  isBusinessType,
} from '../../../../../packages/core/src/config/business-profiles.js';
import type {
  BusinessType,
  StaffLabel,
} from '../../../../../packages/core/src/types.js';

export type UiBusinessType = BusinessType;

export interface UiSuggestedService {
  id: string;
  name: string;
  durationMinutes: number;
  price: number;
}

export interface UiBusinessProfileOption {
  type: UiBusinessType;
  displayName: string;
  staffSingular: string;
  staffPlural: string;
  suggestedServices: UiSuggestedService[];
}

export interface StaffLabelSource {
  businessType?: string;
  staffLabelSingular?: string;
  staffLabelPlural?: string;
}

function toUiProfile(type: BusinessType): UiBusinessProfileOption {
  const profile = BUSINESS_PROFILES[type];
  return {
    type: profile.type,
    displayName: profile.displayName,
    staffSingular: profile.staffLabel.singular,
    staffPlural: profile.staffLabel.plural,
    suggestedServices: profile.suggestedServices.map((service) => ({
      id: service.id,
      name: service.name,
      durationMinutes: service.durationMinutes,
      price: service.suggestedPriceCop,
    })),
  };
}

export const UI_BUSINESS_PROFILES: readonly UiBusinessProfileOption[] =
  BUSINESS_TYPES.map(toUiProfile);

/** Normaliza un tipo de negocio externo; los valores desconocidos usan el perfil por defecto. */
export function normalizeUiBusinessType(type: string | undefined): UiBusinessType {
  return isBusinessType(type) ? type : BUSINESS_TYPES[0];
}

export function getUiBusinessProfile(type: string | undefined): UiBusinessProfileOption {
  return toUiProfile(normalizeUiBusinessType(type));
}

export function resolveStaffLabels(config: StaffLabelSource | undefined): StaffLabel {
  const businessType = isBusinessType(config?.businessType) ? config.businessType : undefined;
  const singular = config?.staffLabelSingular?.trim() ?? '';
  const plural = config?.staffLabelPlural?.trim() ?? '';
  return getStaffLabel({
    businessType,
    staffLabel: singular && plural ? { singular, plural } : undefined,
  });
}

export function staffPluralLabel(config: StaffLabelSource | undefined): string {
  return capitalizeStaffLabel(resolveStaffLabels(config).plural);
}

export function staffSingularLabel(config: StaffLabelSource | undefined): string {
  return capitalizeStaffLabel(resolveStaffLabels(config).singular);
}
