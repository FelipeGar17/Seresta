import type { OwnerProfile, SerestaModality } from '../../domain/types';
import { ActionButton, ModalitySwitcher } from '../../widgets';

export interface PublicNavbarProps {
  selectedModality: SerestaModality | null;
  owner: OwnerProfile | null;
  onGoHome: () => void;
  onSelectModality: (modality: SerestaModality) => void;
  onGoAuth: (mode: 'login' | 'register', modality?: SerestaModality) => void;
  onGoDashboard: () => void;
}

export function PublicNavbar({
  selectedModality,
  owner,
  onGoHome,
  onSelectModality,
  onGoAuth,
  onGoDashboard,
}: PublicNavbarProps) {
  return (
    <header className="top-navbar">
      <div className="top-navbar-inner">
        <button type="button" className="brand-mark" onClick={onGoHome}>
          <img src="/assets/seresta-logo.svg" alt="Seresta" />
        </button>

        <ModalitySwitcher
          activeModality={selectedModality ?? 'intermediaria'}
          onSelect={onSelectModality}
          labels={{
            local: 'Seresta Local',
            intermediaria: 'Seresta Intermediaria',
            seresta: 'Seresta',
          }}
        />

        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          {owner ? (
            <ActionButton variant="primary" size="sm" onClick={onGoDashboard}>
              Ir a mi panel ({owner.displayName})
            </ActionButton>
          ) : (
            <>
              <ActionButton
                variant="ghost"
                size="sm"
                onClick={() =>
                  onGoAuth('login', selectedModality ?? 'intermediaria')
                }
              >
                Iniciar sesión
              </ActionButton>
              <ActionButton
                variant="primary"
                size="sm"
                onClick={() =>
                  onGoAuth('register', selectedModality ?? 'intermediaria')
                }
              >
                Crear cuenta
              </ActionButton>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
