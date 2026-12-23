import type { ReactNode } from 'react';
import { dashboardContextForModality } from '../domain/guide-scripts';
import type {
  AvatarPose,
  OwnerProfile,
  SerestaModality,
} from '../domain/types';
import { ActionButton } from './ActionButton';
import { ModalitySwitcher } from './ModalitySwitcher';
import { SerestaAvatarGuide } from './SerestaAvatarGuide';
import { StatusBadge } from './StatusBadge';

export interface DashboardShellProps {
  owner: OwnerProfile;
  activeModality: SerestaModality;
  onSwitchModality: (modality: SerestaModality) => void;
  onNavigatePublicHome: () => void;
  onLogout: () => void;
  guideOverride?: {
    pose: AvatarPose;
    title: string;
    message: string;
  } | null;
  onClearGuideOverride?: () => void;
  children: ReactNode;
}

export function DashboardShell({
  owner,
  activeModality,
  onSwitchModality,
  onNavigatePublicHome,
  onLogout,
  guideOverride,
  onClearGuideOverride,
  children,
}: DashboardShellProps) {
  return (
    <div>
      <header className="top-navbar">
        <div className="top-navbar-inner">
          <button
            type="button"
            className="brand-mark"
            onClick={onNavigatePublicHome}
            title="Volver a la portada pública de Seresta"
          >
            <img src="/assets/seresta-isotipo.svg" alt="" />
            <span>Seresta · Panel de Propietario</span>
          </button>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '0.65rem',
            }}
          >
            <StatusBadge tone="info">{owner.displayName}</StatusBadge>
            <ActionButton
              variant="ghost"
              size="sm"
              onClick={onNavigatePublicHome}
            >
              Ver sitio público
            </ActionButton>
            <ActionButton variant="secondary" size="sm" onClick={onLogout}>
              Cerrar sesión
            </ActionButton>
          </div>
        </div>
      </header>

      <div className="page-container">
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
          }}
        >
          <div>
            <div
              style={{
                fontSize: '0.8rem',
                fontWeight: 600,
                color: 'var(--text-muted)',
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Cuenta Global Seresta ({owner.email})
            </div>
            <h2 style={{ margin: '0.15rem 0 0', fontSize: '1.35rem' }}>
              Elige la modalidad que deseas gestionar
            </h2>
          </div>

          <ModalitySwitcher
            activeModality={activeModality}
            onSelect={onSwitchModality}
          />
        </div>

        <SerestaAvatarGuide
          contextKey={dashboardContextForModality(activeModality)}
          overrideBubble={guideOverride}
          onClearOverride={onClearGuideOverride}
        />

        {children}
      </div>
    </div>
  );
}
