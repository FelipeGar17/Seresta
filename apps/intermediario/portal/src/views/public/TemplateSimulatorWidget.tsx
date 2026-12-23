import { useState } from 'react';
import type {
  BusinessProfileCatalog,
  BusinessType,
} from '../../domain/types';
import { ActionButton, StatusBadge, SurfaceCard } from '../../widgets';

export interface TemplateSimulatorWidgetProps {
  profiles: readonly BusinessProfileCatalog[];
}

type SimStep = 'welcome' | 'services' | 'booking-summary';

const formatCop = (amount: number): string =>
  new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(amount);

export function TemplateSimulatorWidget({
  profiles,
}: TemplateSimulatorWidgetProps) {
  const [selectedType, setSelectedType] = useState<BusinessType>('barberia');
  const [simStep, setSimStep] = useState<SimStep>('welcome');

  const activeProfile =
    profiles.find((p) => p.type === selectedType) ?? profiles[0];

  if (!activeProfile) return null;

  const firstService = activeProfile.suggestedServices[0];
  const demoBusinessName = `Demo ${activeProfile.displayName} Colombia`;
  const demoCode = `BOG-${activeProfile.type.slice(0, 5).toUpperCase()}`;

  return (
    <SurfaceCard
      title="Vista de prueba interactiva con plantillas multi-rubro"
      subtitle="Selecciona tu tipo de negocio para previsualizar cómo Seresta Intermediaria adapta vocabulario, servicios y atención en WhatsApp."
      headerRight={
        <StatusBadge tone="success">
          {activeProfile.staffEmoji} Etiqueta: {activeProfile.staffLabel.singular}
        </StatusBadge>
      }
    >
      <div className="form-stack">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
          {profiles.map((profile) => (
            <ActionButton
              key={profile.type}
              size="sm"
              variant={profile.type === selectedType ? 'primary' : 'secondary'}
              onClick={() => {
                setSelectedType(profile.type);
                setSimStep('welcome');
              }}
            >
              {profile.staffEmoji} {profile.displayName}
            </ActionButton>
          ))}
        </div>

        <div className="grid-2">
          <div className="item-row-card">
            <strong>
              Plantilla precargada para {activeProfile.displayName}
            </strong>
            <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              Equipo denominado automáticamente como{' '}
              <strong>
                «{activeProfile.staffLabel.singular} /{' '}
                {activeProfile.staffLabel.plural}»
              </strong>
              . Servicios iniciales sugeridos (100 % editables al registrarte):
            </div>
            <ul
              style={{
                margin: 0,
                paddingLeft: '1.1rem',
                fontSize: '0.85rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.3rem',
              }}
            >
              {activeProfile.suggestedServices.map((srv) => (
                <li key={srv.id}>
                  {activeProfile.serviceEmoji} <strong>{srv.name}</strong> ·{' '}
                  {srv.durationMinutes} min · {formatCop(srv.suggestedPriceCop)}
                </li>
              ))}
            </ul>
          </div>

          <div className="wa-sim-box">
            <div className="wa-bubble wa-bubble--user">
              Hola, quiero agendar en {demoBusinessName} [local:{demoCode}]
            </div>
            <div className="wa-bubble wa-bubble--bot">
              {`¡Hola! Bienvenido a *${demoBusinessName}*.\n¿Qué deseas hacer hoy?\n1. Agendar cita con ${activeProfile.staffLabel.singular}\n2. Ver servicios y precios\n3. Consultar o cancelar mi cita`}
            </div>

            {simStep === 'services' && (
              <>
                <div className="wa-bubble wa-bubble--user">
                  2 · Ver servicios y precios
                </div>
                <div className="wa-bubble wa-bubble--bot">
                  {`Servicios disponibles:\n` +
                    activeProfile.suggestedServices
                      .map(
                        (s, i) =>
                          `${i + 1}. ${s.name} (${s.durationMinutes} min) — ${formatCop(s.suggestedPriceCop)}`,
                      )
                      .join('\n')}
                </div>
              </>
            )}

            {simStep === 'booking-summary' && firstService && (
              <>
                <div className="wa-bubble wa-bubble--user">
                  Quiero {firstService.name} mañana a las 10:00 am
                </div>
                <div className="wa-bubble wa-bubble--bot">
                  {`${activeProfile.serviceEmoji} *Resumen de tu reserva*\n• Servicio: ${firstService.name}\n• ${activeProfile.staffLabel.singular}: Camila (disponible en Google Calendar)\n• Horario: Mañana 10:00 a. m. (${firstService.durationMinutes} min)\n• Valor: ${formatCop(firstService.suggestedPriceCop)}\n\n¿Confirmas tu cita?`}
                </div>
              </>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
              <ActionButton
                size="sm"
                variant="secondary"
                onClick={() => setSimStep('services')}
              >
                Simular «Ver precios»
              </ActionButton>
              <ActionButton
                size="sm"
                variant="primary"
                onClick={() => setSimStep('booking-summary')}
              >
                Simular «Agendar cita»
              </ActionButton>
            </div>
          </div>
        </div>
      </div>
    </SurfaceCard>
  );
}
