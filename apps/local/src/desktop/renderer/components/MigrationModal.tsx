import {
  IconAlertTriangle,
  IconBrandWhatsapp,
  IconCalendar,
  IconDatabase,
  IconSettings,
  IconShieldCheck,
} from '@tabler/icons-preact';
import type { MigrationItemKey, MigrationOffer } from '../api.js';
import {
  migrationItemDescription,
  migrationItemTitle,
} from '../data-copy.js';

export interface MigrationModalProps {
  offer: MigrationOffer;
  busy: 'apply' | 'dismiss' | null;
  error: string | null;
  onApply(): void;
  onDismiss(): void;
}

function ItemIcon({ itemKey }: { itemKey: MigrationItemKey }) {
  switch (itemKey) {
    case 'businessConfigPath':
      return <IconSettings size={19} aria-hidden="true" />;
    case 'sqliteDatabasePath':
      return <IconDatabase size={19} aria-hidden="true" />;
    case 'whatsappAuthDataPath':
      return <IconBrandWhatsapp size={19} aria-hidden="true" />;
    case 'googleAuthDir':
      return <IconCalendar size={19} aria-hidden="true" />;
  }
}

export function MigrationModal(props: MigrationModalProps) {
  const totalFiles = props.offer.items.reduce((sum, item) => sum + item.fileCount, 0);

  return (
    <div class="first-run-overlay migration-overlay">
      <div
        class="first-run-card migration-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="migration-title"
        aria-describedby="migration-desc"
      >
        <div class="migration-head">
          <div class="migration-icon" aria-hidden="true">
            <IconDatabase size={26} />
          </div>
          <div>
            <span class="wizard-eyebrow">Instalación anterior detectada</span>
            <h2 id="migration-title" class="migration-title">
              ¿Quieres traer los datos de Seresta que ya estaban en este equipo?
            </h2>
          </div>
        </div>

        <p id="migration-desc" class="migration-lead">
          Encontramos archivos de una configuración anterior. Podemos copiarlos a la ubicación nueva
          de la app para que conserves tus servicios, tu base de datos y tus sesiones.
        </p>

        <ul class="migration-items" aria-label="Datos disponibles para copiar">
          {props.offer.items.map((item) => (
            <li key={item.key} class="migration-item">
              <span class="migration-item-icon" aria-hidden="true">
                <ItemIcon itemKey={item.key} />
              </span>
              <div class="migration-item-copy">
                <strong>{migrationItemTitle(item.key)}</strong>
                <span>{migrationItemDescription(item)}</span>
              </div>
            </li>
          ))}
        </ul>

        <div class="migration-note">
          <IconShieldCheck size={18} aria-hidden="true" />
          <span>
            Solo copiamos ({totalFiles} archivo{totalFiles === 1 ? '' : 's'}). Los archivos
            originales no se mueven ni se borran, y no se sobrescribe nada que ya exista en la
            ubicación nueva.
          </span>
        </div>

        {props.error && (
          <div class="inline-callout migration-error" role="alert">
            <div class="inline-callout-head">
              <IconAlertTriangle size={18} aria-hidden="true" />
              <strong>No se pudieron copiar todos los datos</strong>
            </div>
            <span class="field-hint">{props.error}</span>
          </div>
        )}

        <div class="migration-actions">
          <button
            type="button"
            class="btn btn-ghost"
            disabled={props.busy !== null}
            onClick={props.onDismiss}
          >
            {props.busy === 'dismiss' ? 'Omitiendo.' : 'Ahora no, empezar de cero'}
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={props.busy !== null}
            onClick={props.onApply}
          >
            {props.busy === 'apply' ? 'Copiando datos.' : 'Copiar datos a Seresta'}
          </button>
        </div>
      </div>
    </div>
  );
}
