import type { AvatarPose, SerestaModality } from './types';

export interface GuideBubbleStep {
  pose: AvatarPose;
  speakerTitle: string;
  dialogue: string;
}

export type GuideContextKey =
  | 'landing-home'
  | 'public-local'
  | 'public-intermediaria'
  | 'public-seresta'
  | 'auth-global'
  | 'dashboard-intermediaria'
  | 'dashboard-local'
  | 'dashboard-seresta';

export const GUIDE_SCRIPTS: Record<GuideContextKey, readonly GuideBubbleStep[]> =
  {
    'landing-home': [
      {
        pose: 'saludo',
        speakerTitle: '¡Hola! Soy Seresta, tu guía de agenda',
        dialogue:
          'Aquí puedes elegir cómo quieres atender citas por WhatsApp: en el PC de tu local, 24/7 en la nube lista en minutos, o conectando tu propio número oficial.',
      },
      {
        pose: 'explicando',
        speakerTitle: 'Una sola cuenta para todo el ecosistema',
        dialogue:
          'Explora cualquiera de las tres modalidades arriba. Cuando crees tu cuenta global, recordaré qué producto estabas viendo para llevarte directo a ese panel.',
      },
    ],
    'public-local': [
      {
        pose: 'trabajando',
        speakerTitle: 'Seresta Local vive en tu computador Windows',
        dialogue:
          'Desde esta web solo inicias sesión, activas tu licencia y descargas el instalador .exe. Toda la configuración de tu agenda ocurre dentro de la aplicación.',
      },
    ],
    'public-intermediaria': [
      {
        pose: 'feliz',
        speakerTitle: '¡Pruébame abajo con una plantilla de tu rubro!',
        dialogue:
          'Seresta Intermediaria funciona 24/7 en la nube sin dejar un PC encendido. Elige Barbería, Odontología, Uñas o tu rubro en el simulador para ver cómo atiendo.',
      },
      {
        pose: 'explicando',
        speakerTitle: 'Enlace y QR exclusivos para tu negocio',
        dialogue:
          'Al registrarte configuras servicios, equipo y horarios con descanso de almuerzo, conectas Google Calendar y recibes tu código QR oficial listo para compartir.',
      },
    ],
    'public-seresta': [
      {
        pose: 'pensando',
        speakerTitle: 'Edición con tu propio número en WhatsApp Business',
        dialogue:
          'Esta modalidad conectará tu propio número mediante permisos oficiales de Meta a nuestro motor en la nube. Ya puedes crear tu cuenta y dejar tu perfil listo.',
      },
    ],
    'auth-global': [
      {
        pose: 'saludo',
        speakerTitle: 'Tu llave única para las 3 modalidades',
        dialogue:
          'Tu inicio de sesión del portal es independiente de Google Calendar: primero entras a tu cuenta Seresta y adentro decides cuándo conectar tu calendario.',
      },
    ],
    'dashboard-intermediaria': [
      {
        pose: 'explicando',
        speakerTitle: 'Configura tu rubro, equipo y horarios multi-tramo',
        dialogue:
          'Si cambias el tipo de negocio en el asistente, adapto automáticamente la etiqueta de tu equipo (barbero, odontólogo, manicurista…) y te sugiero servicios base.',
      },
      {
        pose: 'pensando',
        speakerTitle: 'Baja segura: archiva antes de eliminar',
        dialogue:
          'Si alguien de tu equipo sale de descanso, usa «Archivar»: conserva su historial y calendario. Si tiene citas futuras confirmadas, bloqueo el borrado permanente para proteger tu agenda.',
      },
      {
        pose: 'celebracion',
        speakerTitle: 'Comparte tu QR cuando todo esté en verde',
        dialogue:
          'En la pestaña «Enlace y QR» tienes tu link wa.me con el código único de tu local para tus historias de Instagram o recepción.',
      },
    ],
    'dashboard-local': [
      {
        pose: 'feliz',
        speakerTitle: 'Panel Web de Seresta Local',
        dialogue:
          'Aquí consultas tu licencia, tu plan y descargas el instalador .exe para Windows. Una vez instalado en tu recepción, yo te guiaré dentro del programa.',
      },
    ],
    'dashboard-seresta': [
      {
        pose: 'trabajando',
        speakerTitle: 'Base lista para Meta Business Platform',
        dialogue:
          'Dejamos preparada la arquitectura en tu cuenta para cuando activemos el flujo de permisos de Meta (Embedded Signup) con tu propio número.',
      },
    ],
  };

export const publicContextForModality = (
  modality: SerestaModality,
): GuideContextKey => {
  if (modality === 'local') return 'public-local';
  if (modality === 'seresta') return 'public-seresta';
  return 'public-intermediaria';
};

export const dashboardContextForModality = (
  modality: SerestaModality,
): GuideContextKey => {
  if (modality === 'local') return 'dashboard-local';
  if (modality === 'seresta') return 'dashboard-seresta';
  return 'dashboard-intermediaria';
};
