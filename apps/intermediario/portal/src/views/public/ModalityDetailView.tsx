import { publicContextForModality } from '../../domain/guide-scripts';
import type {
  BusinessProfileCatalog,
  ModalityCatalogEntry,
  SerestaModality,
} from '../../domain/types';
import {
  ActionButton,
  SerestaAvatarGuide,
  StatusBadge,
  SurfaceCard,
} from '../../widgets';
import { TemplateSimulatorWidget } from './TemplateSimulatorWidget';

export interface ModalityDetailViewProps {
  modality: ModalityCatalogEntry;
  profiles: readonly BusinessProfileCatalog[];
  onStartAuth: (mode: 'login' | 'register', modality: SerestaModality) => void;
  onBackHome: () => void;
}

interface PlanOption {
  name: string;
  priceLabel: string;
  summary: string;
  features: readonly string[];
}

const PLANS_BY_MODALITY: Record<SerestaModality, readonly PlanOption[]> = {
  local: [
    {
      name: 'Licencia Local Negocio',
      priceLabel: 'Pago por licencia de escritorio',
      summary:
        'Instala Seresta en el computador Windows de tu recepción y opera con tu sesión local.',
      features: [
        'Descarga directa del instalador .exe desde tu cuenta Seresta',
        'Asistente visual paso a paso dentro de la app de escritorio',
        'Cero cobro variable por mensaje de WhatsApp Cloud API',
        'Respaldo local automático y múltiples profesionales',
      ],
    },
  ],
  intermediaria: [
    {
      name: 'Plan Inicio Nube',
      priceLabel: '~COP 29.900 / mes (orientativo MVP)',
      summary:
        'Ideal para locales independientes que buscan atención 24/7 sin computador encendido.',
      features: [
        'Hasta 2 profesionales con Google Calendar individual',
        'Tope mensual incluido (~400 citas/mes) + recargas opcionales',
        'Notificaciones push gratuitas directo en Google Calendar',
        'Enlace wa.me exclusivo y código QR de tu negocio',
      ],
    },
    {
      name: 'Plan Equipo Nube',
      priceLabel: 'Escalable por equipo y volumen',
      summary:
        'Para barberías, salones o consultorios con mayor rotación de profesionales y citas.',
      features: [
        '3 o más profesionales activos con horarios multi-tramo',
        'Mayor cupo mensual de citas y alertas prioritarias',
        'Baja segura de equipo sin perder historial de agenda',
      ],
    },
  ],
  seresta: [
    {
      name: 'Seresta Número Propio (Meta Business)',
      priceLabel: 'Próxima etapa · Base de cuenta disponible',
      summary:
        'Vincula el número oficial de tu marca mediante permisos de Meta a nuestro motor en la nube.',
      features: [
        'Tu propio número en WhatsApp Business Platform (Coexistence / Embedded Signup)',
        'Aprovecha la franja mensual de conversaciones de servicio de tu propia cuenta Meta',
        'Regístrate hoy para dejar tu cuenta Seresta lista para la activación',
      ],
    },
  ],
};

export function ModalityDetailView({
  modality,
  profiles,
  onStartAuth,
  onBackHome,
}: ModalityDetailViewProps) {
  const plans = PLANS_BY_MODALITY[modality.id];

  return (
    <div className="page-container">
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <ActionButton variant="ghost" size="sm" onClick={onBackHome}>
          ← Volver a las 3 modalidades
        </ActionButton>
      </div>

      <SurfaceCard
        title={modality.name}
        subtitle={modality.tagline}
        highlighted
        headerRight={
          modality.availability === 'available' ? (
            <StatusBadge tone="success">Disponible en portal</StatusBadge>
          ) : (
            <StatusBadge tone="warning">Base arquitectónica lista</StatusBadge>
          )
        }
      >
        <div className="form-stack">
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>
            {modality.idealFor}
          </p>

          <div>
            <strong style={{ fontSize: '0.9rem' }}>
              ¿Qué haces en este portal web para {modality.name}?
            </strong>
            <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem', fontSize: '0.88rem' }}>
              {modality.portalCapabilities.map((cap) => (
                <li key={cap}>{cap}</li>
              ))}
            </ul>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
            <ActionButton
              variant="primary"
              onClick={() => onStartAuth('register', modality.id)}
            >
              Crear mi cuenta para {modality.name}
            </ActionButton>
            <ActionButton
              variant="secondary"
              onClick={() => onStartAuth('login', modality.id)}
            >
              Ya tengo cuenta Seresta
            </ActionButton>
          </div>
        </div>
      </SurfaceCard>

      <SerestaAvatarGuide
        contextKey={publicContextForModality(modality.id)}
      />

      {modality.id === 'intermediaria' && (
        <TemplateSimulatorWidget profiles={profiles} />
      )}

      <div className="grid-2">
        {plans.map((plan) => (
          <SurfaceCard
            key={plan.name}
            title={plan.name}
            subtitle={plan.summary}
            headerRight={<StatusBadge tone="info">{plan.priceLabel}</StatusBadge>}
          >
            <ul
              style={{
                margin: 0,
                paddingLeft: '1.15rem',
                fontSize: '0.88rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.35rem',
              }}
            >
              {plan.features.map((feat) => (
                <li key={feat}>{feat}</li>
              ))}
            </ul>
          </SurfaceCard>
        ))}
      </div>
    </div>
  );
}
