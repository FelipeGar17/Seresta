/**
 * Catálogo UI de tipos de negocio. Debe mantenerse alineado con
 * `packages/core/src/config/business-profiles.ts` (fuente canónica del núcleo).
 * Se duplica aquí porque el tsconfig del renderer no incluye packages/core.
 */

export type UiBusinessType =
  | 'barberia'
  | 'peluqueria'
  | 'unas'
  | 'estetica'
  | 'odontologia'
  | 'consultorio'
  | 'otro';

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

export const UI_BUSINESS_PROFILES: readonly UiBusinessProfileOption[] = [
  {
    type: 'barberia',
    displayName: 'Barbería',
    staffSingular: 'barbero',
    staffPlural: 'barberos',
    suggestedServices: [
      { id: 'corte-cabello', name: 'Corte de cabello', durationMinutes: 30, price: 25000 },
      { id: 'corte-y-barba', name: 'Corte y barba', durationMinutes: 45, price: 40000 },
      { id: 'arreglo-barba', name: 'Arreglo de barba', durationMinutes: 20, price: 15000 },
    ],
  },
  {
    type: 'peluqueria',
    displayName: 'Peluquería / Salón de belleza',
    staffSingular: 'estilista',
    staffPlural: 'estilistas',
    suggestedServices: [
      { id: 'corte-cabello', name: 'Corte de cabello', durationMinutes: 45, price: 35000 },
      { id: 'cepillado', name: 'Cepillado / peinado', durationMinutes: 45, price: 30000 },
      { id: 'tinte-coloracion', name: 'Tinte / coloración', durationMinutes: 90, price: 120000 },
    ],
  },
  {
    type: 'unas',
    displayName: 'Estudio de uñas',
    staffSingular: 'manicurista',
    staffPlural: 'manicuristas',
    suggestedServices: [
      { id: 'manicura-tradicional', name: 'Manicura tradicional', durationMinutes: 45, price: 25000 },
      { id: 'manicura-semipermanente', name: 'Manicura semipermanente', durationMinutes: 60, price: 45000 },
      { id: 'pedicura', name: 'Pedicura', durationMinutes: 50, price: 30000 },
    ],
  },
  {
    type: 'estetica',
    displayName: 'Centro de estética / Spa',
    staffSingular: 'especialista',
    staffPlural: 'especialistas',
    suggestedServices: [
      { id: 'limpieza-facial', name: 'Limpieza facial profunda', durationMinutes: 60, price: 80000 },
      { id: 'masaje-relajante', name: 'Masaje relajante', durationMinutes: 60, price: 90000 },
      { id: 'diseno-cejas', name: 'Diseño de cejas', durationMinutes: 25, price: 25000 },
    ],
  },
  {
    type: 'odontologia',
    displayName: 'Consultorio odontológico',
    staffSingular: 'odontólogo',
    staffPlural: 'odontólogos',
    suggestedServices: [
      { id: 'valoracion-odontologica', name: 'Valoración odontológica', durationMinutes: 30, price: 50000 },
      { id: 'limpieza-dental', name: 'Limpieza dental / profilaxis', durationMinutes: 45, price: 90000 },
      { id: 'control-ortodoncia', name: 'Control de ortodoncia', durationMinutes: 30, price: 70000 },
    ],
  },
  {
    type: 'consultorio',
    displayName: 'Consultorio profesional',
    staffSingular: 'profesional',
    staffPlural: 'profesionales',
    suggestedServices: [
      { id: 'consulta-inicial', name: 'Consulta inicial', durationMinutes: 45, price: 90000 },
      { id: 'consulta-control', name: 'Consulta de control', durationMinutes: 30, price: 60000 },
    ],
  },
  {
    type: 'otro',
    displayName: 'Otro negocio de citas',
    staffSingular: 'profesional',
    staffPlural: 'profesionales',
    suggestedServices: [
      { id: 'cita-general', name: 'Cita general', durationMinutes: 30, price: 50000 },
      { id: 'asesoria', name: 'Asesoría personalizada', durationMinutes: 45, price: 70000 },
    ],
  },
] as const;

export function getUiBusinessProfile(type: string | undefined): UiBusinessProfileOption {
  return UI_BUSINESS_PROFILES.find((profile) => profile.type === type) ?? UI_BUSINESS_PROFILES[0];
}

export function resolveStaffLabels(config: { businessType?: string; staffLabelSingular?: string; staffLabelPlural?: string } | undefined): { singular: string; plural: string } {
  const singular = config?.staffLabelSingular?.trim();
  const plural = config?.staffLabelPlural?.trim();
  if (singular && plural) return { singular, plural };
  const profile = getUiBusinessProfile(config?.businessType);
  return { singular: profile.staffSingular, plural: profile.staffPlural };
}

export function staffPluralLabel(config: { businessType?: string; staffLabelSingular?: string; staffLabelPlural?: string } | undefined): string {
  const { plural } = resolveStaffLabels(config);
  return plural.charAt(0).toLocaleUpperCase('es-CO') + plural.slice(1);
}

export function staffSingularLabel(config: { businessType?: string; staffLabelSingular?: string; staffLabelPlural?: string } | undefined): string {
  const { singular } = resolveStaffLabels(config);
  return singular.charAt(0).toLocaleUpperCase('es-CO') + singular.slice(1);
}
