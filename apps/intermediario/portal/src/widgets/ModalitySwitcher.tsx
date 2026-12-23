import type { SerestaModality } from '../domain/types';

export interface ModalitySwitcherProps {
  activeModality: SerestaModality;
  onSelect: (modality: SerestaModality) => void;
  labels?: Partial<Record<SerestaModality, string>>;
}

const DEFAULT_LABELS: Record<SerestaModality, string> = {
  local: 'Seresta Local (PC)',
  intermediaria: 'Seresta Intermediaria (Nube)',
  seresta: 'Seresta (Número Propio)',
};

const ORDER: readonly SerestaModality[] = ['local', 'intermediaria', 'seresta'];

export function ModalitySwitcher({
  activeModality,
  onSelect,
  labels,
}: ModalitySwitcherProps) {
  return (
    <div
      className="pill-tabs"
      role="tablist"
      aria-label="Modalidades de Seresta"
    >
      {ORDER.map((modality) => {
        const isActive = activeModality === modality;
        return (
          <button
            key={modality}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={`pill-tab ${isActive ? 'pill-tab--active' : ''}`}
            onClick={() => onSelect(modality)}
          >
            {labels?.[modality] ?? DEFAULT_LABELS[modality]}
          </button>
        );
      })}
    </div>
  );
}
