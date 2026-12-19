import type {
  BusinessType,
  ConfiguracionNegocio,
  StaffLabel,
} from '../types.js';
import { normalizeIntent } from '../nlp/normalize.js';

export const DEFAULT_BUSINESS_TYPE: BusinessType = 'barberia';

export const BUSINESS_TYPES = [
  'barberia',
  'peluqueria',
  'unas',
  'estetica',
  'odontologia',
  'consultorio',
  'otro',
] as const satisfies readonly BusinessType[];

export interface SuggestedServiceTemplate {
  id: string;
  name: string;
  aliases: readonly string[];
  durationMinutes: number;
  suggestedPriceCop: number;
}

export interface BusinessProfile {
  type: BusinessType;
  displayName: string;
  staffLabel: StaffLabel;
  staffEmoji: string;
  serviceEmoji: string;
  suggestedServices: readonly SuggestedServiceTemplate[];
}

export const BUSINESS_PROFILES: Readonly<Record<BusinessType, BusinessProfile>> =
  {
    barberia: {
      type: 'barberia',
      displayName: 'Barbería',
      staffLabel: { singular: 'barbero', plural: 'barberos' },
      staffEmoji: '💈',
      serviceEmoji: '✂️',
      suggestedServices: [
        {
          id: 'corte-cabello',
          name: 'Corte de cabello',
          aliases: ['corte', 'corte de pelo'],
          durationMinutes: 30,
          suggestedPriceCop: 25_000,
        },
        {
          id: 'corte-y-barba',
          name: 'Corte y barba',
          aliases: ['combo corte y barba'],
          durationMinutes: 45,
          suggestedPriceCop: 40_000,
        },
        {
          id: 'arreglo-barba',
          name: 'Arreglo de barba',
          aliases: ['barba', 'perfilado de barba'],
          durationMinutes: 20,
          suggestedPriceCop: 15_000,
        },
      ],
    },
    peluqueria: {
      type: 'peluqueria',
      displayName: 'Peluquería / Salón de belleza',
      staffLabel: { singular: 'estilista', plural: 'estilistas' },
      staffEmoji: '💇',
      serviceEmoji: '✂️',
      suggestedServices: [
        {
          id: 'corte-cabello',
          name: 'Corte de cabello',
          aliases: ['corte', 'corte dama'],
          durationMinutes: 45,
          suggestedPriceCop: 35_000,
        },
        {
          id: 'cepillado',
          name: 'Cepillado / peinado',
          aliases: ['cepillado', 'peinado', 'blower'],
          durationMinutes: 45,
          suggestedPriceCop: 30_000,
        },
        {
          id: 'tinte-coloracion',
          name: 'Tinte / coloración',
          aliases: ['tinte', 'coloracion', 'tintura'],
          durationMinutes: 90,
          suggestedPriceCop: 120_000,
        },
      ],
    },
    unas: {
      type: 'unas',
      displayName: 'Estudio de uñas',
      staffLabel: { singular: 'manicurista', plural: 'manicuristas' },
      staffEmoji: '💅',
      serviceEmoji: '💅',
      suggestedServices: [
        {
          id: 'manicura-tradicional',
          name: 'Manicura tradicional',
          aliases: ['manicura', 'manicure'],
          durationMinutes: 45,
          suggestedPriceCop: 25_000,
        },
        {
          id: 'manicura-semipermanente',
          name: 'Manicura semipermanente',
          aliases: ['semipermanente', 'unas en gel'],
          durationMinutes: 60,
          suggestedPriceCop: 45_000,
        },
        {
          id: 'pedicura',
          name: 'Pedicura',
          aliases: ['pedicure'],
          durationMinutes: 50,
          suggestedPriceCop: 30_000,
        },
      ],
    },
    estetica: {
      type: 'estetica',
      displayName: 'Centro de estética / Spa',
      staffLabel: { singular: 'especialista', plural: 'especialistas' },
      staffEmoji: '✨',
      serviceEmoji: '✨',
      suggestedServices: [
        {
          id: 'limpieza-facial',
          name: 'Limpieza facial profunda',
          aliases: ['limpieza facial', 'facial'],
          durationMinutes: 60,
          suggestedPriceCop: 80_000,
        },
        {
          id: 'masaje-relajante',
          name: 'Masaje relajante',
          aliases: ['masaje'],
          durationMinutes: 60,
          suggestedPriceCop: 90_000,
        },
        {
          id: 'diseno-cejas',
          name: 'Diseño de cejas',
          aliases: ['cejas', 'depilacion de cejas'],
          durationMinutes: 25,
          suggestedPriceCop: 25_000,
        },
      ],
    },
    odontologia: {
      type: 'odontologia',
      displayName: 'Consultorio odontológico',
      staffLabel: { singular: 'odontólogo', plural: 'odontólogos' },
      staffEmoji: '🦷',
      serviceEmoji: '🦷',
      suggestedServices: [
        {
          id: 'valoracion-odontologica',
          name: 'Valoración odontológica',
          aliases: ['valoracion', 'revision dental', 'consulta dental'],
          durationMinutes: 30,
          suggestedPriceCop: 50_000,
        },
        {
          id: 'limpieza-dental',
          name: 'Limpieza dental / profilaxis',
          aliases: ['limpieza dental', 'profilaxis', 'higiene oral'],
          durationMinutes: 45,
          suggestedPriceCop: 90_000,
        },
        {
          id: 'control-ortodoncia',
          name: 'Control de ortodoncia',
          aliases: ['control brackets', 'ortodoncia'],
          durationMinutes: 30,
          suggestedPriceCop: 70_000,
        },
      ],
    },
    consultorio: {
      type: 'consultorio',
      displayName: 'Consultorio profesional',
      staffLabel: { singular: 'profesional', plural: 'profesionales' },
      staffEmoji: '🩺',
      serviceEmoji: '🩺',
      suggestedServices: [
        {
          id: 'consulta-inicial',
          name: 'Consulta inicial',
          aliases: ['primera vez', 'valoracion inicial'],
          durationMinutes: 45,
          suggestedPriceCop: 90_000,
        },
        {
          id: 'consulta-control',
          name: 'Consulta de control',
          aliases: ['control', 'seguimiento'],
          durationMinutes: 30,
          suggestedPriceCop: 60_000,
        },
      ],
    },
    otro: {
      type: 'otro',
      displayName: 'Otro negocio de citas',
      staffLabel: { singular: 'profesional', plural: 'profesionales' },
      staffEmoji: '👤',
      serviceEmoji: '📅',
      suggestedServices: [
        {
          id: 'cita-general',
          name: 'Cita general',
          aliases: ['servicio general', 'atencion'],
          durationMinutes: 30,
          suggestedPriceCop: 50_000,
        },
        {
          id: 'asesoria',
          name: 'Asesoría personalizada',
          aliases: ['consulta', 'asesoria'],
          durationMinutes: 45,
          suggestedPriceCop: 70_000,
        },
      ],
    },
  };

// Términos normalizados (sin tildes) que identifican una solicitud de cambio
// de profesional en cualquier rubro soportado.
export const STAFF_CHANGE_SYNONYMS: readonly string[] = [
  'barbero',
  'barbera',
  'barberos',
  'barberas',
  'peluquero',
  'peluquera',
  'estilista',
  'estilistas',
  'manicurista',
  'manicuristas',
  'pedicurista',
  'cosmetologo',
  'cosmetologa',
  'esteticista',
  'odontologo',
  'odontologa',
  'odontologos',
  'odontologas',
  'dentista',
  'dentistas',
  'doctor',
  'doctora',
  'doctores',
  'doctoras',
  'medico',
  'medica',
  'terapeuta',
  'terapeutas',
  'especialista',
  'especialistas',
  'profesional',
  'profesionales',
];

const BUSINESS_TYPE_SET: ReadonlySet<string> = new Set(BUSINESS_TYPES);

export const isBusinessType = (value: unknown): value is BusinessType =>
  typeof value === 'string' && BUSINESS_TYPE_SET.has(value);

/**
 * Normaliza entradas humanas como "Odontología", "uñas" o "Barbería" al
 * identificador canónico `BusinessType`. Devuelve `undefined` si no coincide.
 */
export function normalizeBusinessType(value: string): BusinessType | undefined {
  const normalized = normalizeIntent(value).replace(/ñ/gu, 'n').trim();
  return isBusinessType(normalized) ? normalized : undefined;
}

export function getBusinessProfile(type?: BusinessType): BusinessProfile {
  return BUSINESS_PROFILES[type ?? DEFAULT_BUSINESS_TYPE];
}

export function getStaffLabel(
  business?: Pick<ConfiguracionNegocio, 'businessType' | 'staffLabel'>,
): StaffLabel {
  const custom = business?.staffLabel;
  if (custom?.singular.trim() && custom.plural.trim()) {
    return {
      singular: custom.singular.trim(),
      plural: custom.plural.trim(),
    };
  }
  return getBusinessProfile(business?.businessType).staffLabel;
}

export function capitalizeStaffLabel(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return trimmed;
  return `${trimmed.charAt(0).toLocaleUpperCase('es-CO')}${trimmed.slice(1)}`;
}

/**
 * Lista deduplicada de sinónimos normalizados para detectar cambios de
 * profesional, incluyendo la etiqueta personalizada del negocio si existe.
 */
export function getStaffChangeTerms(
  business?: Pick<ConfiguracionNegocio, 'businessType' | 'staffLabel'>,
): string[] {
  const terms = new Set<string>(STAFF_CHANGE_SYNONYMS);
  if (business) {
    const { singular, plural } = getStaffLabel(business);
    for (const raw of [singular, plural]) {
      const normalized = normalizeIntent(raw);
      if (normalized.length >= 3) {
        terms.add(normalized);
      }
    }
  }
  return [...terms];
}
