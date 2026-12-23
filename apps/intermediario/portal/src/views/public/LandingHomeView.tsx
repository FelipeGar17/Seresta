import type {
  ModalityCatalogEntry,
  SerestaModality,
} from '../../domain/types';
import {
  ActionButton,
  SerestaAvatarGuide,
  StatusBadge,
  SurfaceCard,
} from '../../widgets';

export interface LandingHomeViewProps {
  modalities: readonly ModalityCatalogEntry[];
  onExploreModality: (modality: SerestaModality) => void;
  onStartAuth: (mode: 'login' | 'register', modality: SerestaModality) => void;
}

export function LandingHomeView({
  modalities,
  onExploreModality,
  onStartAuth,
}: LandingHomeViewProps) {
  return (
    <div className="page-container">
      <SurfaceCard highlighted>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem',
            maxWidth: 780,
          }}
        >
          <div>
            <StatusBadge tone="info">
              Ecosistema Seresta · Colombia
            </StatusBadge>
          </div>
          <h1 style={{ margin: 0, fontSize: '1.9rem', lineHeight: 1.2 }}>
            Tu asistente inteligente de citas por WhatsApp, en la modalidad que
            mejor se adapta a tu negocio
          </h1>
          <p
            style={{
              margin: 0,
              color: 'var(--text-secondary)',
              fontSize: '1rem',
            }}
          >
            Un solo portal y una sola cuenta global para explorar nuestras tres
            modalidades: desde operación 100 % local en tu computador Windows,
            hasta atención 24/7 en la nube lista en minutos.
          </p>
        </div>
      </SurfaceCard>

      <SerestaAvatarGuide contextKey="landing-home" />

      <div className="grid-3">
        {modalities.map((mod) => {
          const isIntermediaria = mod.id === 'intermediaria';
          const isFoundation = mod.availability === 'foundation-ready';

          return (
            <SurfaceCard
              key={mod.id}
              title={mod.name}
              subtitle={mod.tagline}
              highlighted={isIntermediaria}
              headerRight={
                isFoundation ? (
                  <StatusBadge tone="warning">Base preparada</StatusBadge>
                ) : isIntermediaria ? (
                  <StatusBadge tone="success">Recomendado Nube</StatusBadge>
                ) : (
                  <StatusBadge tone="info">Escritorio Windows</StatusBadge>
                )
              }
            >
              <div className="form-stack">
                <p
                  style={{
                    margin: 0,
                    fontSize: '0.88rem',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {mod.idealFor}
                </p>

                <ul
                  style={{
                    margin: 0,
                    paddingLeft: '1.15rem',
                    fontSize: '0.86rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.35rem',
                  }}
                >
                  {mod.highlights.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '0.5rem',
                    marginTop: '0.35rem',
                  }}
                >
                  <ActionButton
                    variant={isIntermediaria ? 'primary' : 'secondary'}
                    onClick={() => onExploreModality(mod.id)}
                  >
                    Ver planes y detalles
                  </ActionButton>
                  <ActionButton
                    variant="ghost"
                    onClick={() => onStartAuth('register', mod.id)}
                  >
                    Elegir {mod.name} →
                  </ActionButton>
                </div>
              </div>
            </SurfaceCard>
          );
        })}
      </div>
    </div>
  );
}
