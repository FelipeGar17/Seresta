import {
  BUSINESS_PROFILES,
  BUSINESS_TYPES,
  type BusinessProfile,
} from '../../../../packages/core/src/config/business-profiles.js';
import type { SerestaModality } from './types.js';

export interface ModalityCatalogEntry {
  id: SerestaModality;
  name: string;
  tagline: string;
  availability: 'available' | 'foundation-ready';
  idealFor: string;
  highlights: readonly string[];
  portalCapabilities: readonly string[];
}

export const SERESTA_MODALITIES_CATALOG: readonly ModalityCatalogEntry[] = [
  {
    id: 'local',
    name: 'Seresta Local',
    tagline: 'Tu asistente corriendo en el computador Windows de tu negocio',
    availability: 'available',
    idealFor:
      'Negocios con computador en recepción que prefieren operar con su sesión local y cero cobro por mensaje de Meta.',
    highlights: [
      'Instalador de escritorio (.exe) con asistente guiado por Seresta',
      'Conexión directa con tu Google Calendar y tu WhatsApp en tu PC',
      'Gestión de licencia, plan y descargas desde este portal global',
    ],
    portalCapabilities: [
      'Cuenta global y gestión de licencia',
      'Planes y facturación',
      'Descarga verificada del instalador .exe',
    ],
  },
  {
    id: 'intermediaria',
    name: 'Seresta Intermediaria',
    tagline: 'Atención 24/7 en la nube sin tener un computador encendido',
    availability: 'available',
    idealFor:
      'Barberías, salones, estudios de uñas, estética y consultorios en Colombia que quieren activar su agenda en minutos.',
    highlights: [
      'Operación 24/7 en la nube usando el enlace y QR oficial de tu local',
      'Multi-rubro con calendario individual de Google por profesional',
      'Experiencia ágil 100 % en WhatsApp (Flows + respaldo en texto)',
    ],
    portalCapabilities: [
      'Configuración completa de local, equipo, servicios y horarios multi-tramo',
      'Enlace wa.me exclusivo y código QR listo para imprimir o publicar',
      'Conexión Google Calendar Web (Fase 4) y control de plan/consumo (Fase 8)',
    ],
  },
  {
    id: 'seresta',
    name: 'Seresta',
    tagline: 'Toda la potencia en la nube conectada a tu propio número oficial',
    availability: 'foundation-ready',
    idealFor:
      'Negocios consolidados que desean operar 24/7 en la nube vinculando su propio número en WhatsApp Business Platform.',
    highlights: [
      'Tu propio número oficial conectado a nuestro motor conversacional',
      'Permisos gestionados con Meta Business (Embedded Signup / Coexistence)',
      'Misma agenda inteligente, multi-profesional y Google Calendar',
    ],
    portalCapabilities: [
      'Arquitectura de cuenta lista en tu mismo perfil Seresta',
      'Reserva de cupo / preparación de requisitos Meta Business',
      'Vinculación guiada de número propio (próxima etapa)',
    ],
  },
];

export interface PublicCatalogPayload {
  modalities: readonly ModalityCatalogEntry[];
  businessTypes: typeof BUSINESS_TYPES;
  profiles: readonly BusinessProfile[];
}

export const getPublicCatalogPayload = (): PublicCatalogPayload => ({
  modalities: SERESTA_MODALITIES_CATALOG,
  businessTypes: BUSINESS_TYPES,
  profiles: BUSINESS_TYPES.map((type) => BUSINESS_PROFILES[type]),
});
