import {
  IconArchive,
  IconCloudDownload,
  IconCloudUpload,
  IconDatabase,
  IconHistory,
  IconRefresh,
  IconRestore,
  IconShieldCheck,
} from '@tabler/icons-preact';
import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, errorMessage } from '../api.js';
import type { BackupFileSummary, RuntimeUiState } from '../api.js';
import { SerestaCompanion } from '../components/SerestaCompanion.js';
import {
  backupKindLabel,
  formatBackupDate,
  formatBytes,
  isRestorableBackupFile,
} from '../data-copy.js';
import { confirmAction, notify } from '../notify.js';

export interface BackupsViewProps {
  runtimeState: RuntimeUiState;
  hasValidConfig: boolean;
  onReloadConfig(): Promise<void>;
  onStartTour(): void;
  onCelebrate(title: string, subtitle: string): void;
}

type BackupBusy = 'local' | 'export' | 'restore' | null;

export function BackupsView(props: BackupsViewProps) {
  const [files, setFiles] = useState<BackupFileSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [busy, setBusy] = useState<BackupBusy>(null);

  const refreshList = useCallback(async (): Promise<void> => {
    setLoadingList(true);
    try {
      const result = await api.listBackups();
      setFiles(result.files);
      setListError(null);
    } catch (error) {
      setListError(errorMessage(error));
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void refreshList();
  }, [refreshList, props.runtimeState]);

  async function handleCreateLocal(): Promise<void> {
    if (busy) return;
    setBusy('local');
    try {
      const result = await api.createLocalBackup();
      await refreshList();
      notify.success(
        'Copia local creada',
        `Se guardó como ${result.fileName ?? 'copia de seguridad'}. Puedes restaurarla desde esta misma lista.`,
      );
    } catch (error) {
      notify.error('No se pudo crear la copia local', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function handleExport(): Promise<void> {
    if (busy) return;
    setBusy('export');
    try {
      const result = await api.exportBackup();
      if (result.saved) {
        notify.success(
          'Copia exportada',
          `Archivo guardado como ${result.fileName ?? 'copia de seguridad'}. Guárdalo también fuera de este equipo si quieres.`,
        );
      } else {
        notify.info('Exportación cancelada', 'No se guardó ningún archivo.');
      }
    } catch (error) {
      notify.error('No se pudo exportar la copia', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function restoreFrom(selectedName?: string): Promise<void> {
    const confirmed = await confirmAction({
      title: '¿Restaurar una copia de seguridad?',
      text: 'Se detendrá Seresta y se reemplazarán la configuración y la base de datos local por las de la copia elegida. Antes guardaremos automáticamente una copia de los datos actuales.',
      confirmText: 'Restaurar copia',
      cancelText: 'Cancelar',
      tone: 'danger',
    });
    if (!confirmed) return;

    setBusy('restore');
    try {
      const result = await api.restoreBackup(
        selectedName ? { fileName: selectedName } : undefined,
      );
      if (!result.restored) {
        notify.info('Restauración cancelada', 'No se modificaron tus datos.');
        return;
      }
      await props.onReloadConfig();
      await refreshList();
      const safetyNote = result.safetyBackupFile
        ? ` Antes se guardó una copia de los datos anteriores como ${result.safetyBackupFile}.`
        : '';
      notify.success(
        'Copia restaurada',
        `Los datos fueron restaurados desde ${result.fileName ?? 'la copia elegida'}.${safetyNote} Seresta quedó detenida: iníciala cuando quieras.`,
      );
      props.onCelebrate('¡Datos restaurados!', 'La configuración y las citas volvieron al punto de la copia.');
    } catch (error) {
      notify.error('No se pudo restaurar la copia', errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  const hasBackups = files.length > 0;

  return (
    <div class="view-container">
      <header class="view-header">
        <div>
          <h1 class="view-title">Copias de seguridad</h1>
          <p class="view-subtitle">
            Respalda tu configuración y tus citas, o restaura un punto anterior sin perder los datos actuales.
          </p>
        </div>
        <div class="btn-row" data-tour="backups-actions">
          <button
            type="button"
            class="btn"
            disabled={busy !== null || !props.hasValidConfig}
            title={!props.hasValidConfig ? 'Guarda primero una configuración válida.' : undefined}
            onClick={() => void handleCreateLocal()}
          >
            <IconDatabase size={17} aria-hidden="true" />
            {busy === 'local' ? 'Creando.' : 'Crear copia local'}
          </button>
          <button
            type="button"
            class="btn btn-primary"
            disabled={busy !== null || !props.hasValidConfig}
            title={!props.hasValidConfig ? 'Guarda primero una configuración válida.' : undefined}
            onClick={() => void handleExport()}
          >
            <IconCloudUpload size={17} aria-hidden="true" />
            {busy === 'export' ? 'Exportando.' : 'Exportar archivo'}
          </button>
        </div>
      </header>

      <SerestaCompanion section="backups" onStartTour={props.onStartTour} />

      <section class="surface-card backup-info-card">
        <div class="surface-card-body backup-info-body">
          <div class="backup-info-item">
            <IconShieldCheck size={20} aria-hidden="true" />
            <div>
              <strong>Copias automáticas antes de cambios</strong>
              <p>
                Antes de actualizar la app o restaurar una copia, Seresta guarda un respaldo aquí
                mismo. Se conservan las 5 copias más recientes de cada tipo.
              </p>
            </div>
          </div>
          <div class="backup-info-item">
            <IconCloudDownload size={20} aria-hidden="true" />
            <div>
              <strong>Restaurar detiene Seresta</strong>
              <p>
                Al restaurar, se reemplazan la configuración y la base de datos local. La copia de
                seguridad previa queda disponible en la lista por si necesitas volver atrás.
              </p>
            </div>
          </div>
        </div>
      </section>

      {!props.hasValidConfig && (
        <p class="field-hint backup-config-hint">
          Guarda una configuración válida en Configuración para poder crear o exportar copias.
        </p>
      )}

      <section class="surface-card" data-tour="backups-list">
        <div class="surface-card-header">
          <div class="btn-row">
            <IconHistory size={20} aria-hidden="true" />
            <h2 class="surface-card-title">
              Copias guardadas en este equipo ({files.length})
            </h2>
          </div>
          <div class="btn-row">
            <button
              type="button"
              class="btn btn-sm"
              disabled={loadingList || busy !== null}
              onClick={() => void refreshList()}
            >
              <IconRefresh size={15} aria-hidden="true" />
              {loadingList ? 'Actualizando.' : 'Actualizar'}
            </button>
            <button
              type="button"
              class="btn btn-sm"
              disabled={busy !== null}
              onClick={() => void restoreFrom()}
            >
              <IconRestore size={15} aria-hidden="true" />
              {busy === 'restore' ? 'Restaurando.' : 'Restaurar desde archivo'}
            </button>
          </div>
        </div>

        <div class="surface-card-body">
          {listError && (
            <div class="inline-callout" role="alert">
              <div class="inline-callout-head">
                <IconShieldCheck size={18} aria-hidden="true" />
                <strong>No se pudo leer la lista de copias</strong>
              </div>
              <span class="field-hint">{listError}</span>
            </div>
          )}

          {!listError && !loadingList && !hasBackups && (
            <div class="empty-state backup-empty">
              <IconArchive size={28} aria-hidden="true" />
              <p>Aún no hay copias guardadas en este equipo.</p>
              <p class="field-hint">
                Crea tu primera copia local o exporta un archivo para guardarlo en otro lugar.
              </p>
            </div>
          )}

          {!listError && hasBackups && (
            <ul class="backup-list" aria-label="Copias de seguridad locales">
              {files.map((file) => {
                const restorable = isRestorableBackupFile(file);
                return (
                  <li key={file.name} class="backup-row">
                    <div class="backup-row-info">
                      <span class="backup-row-icon" aria-hidden="true">
                        <IconArchive size={19} />
                      </span>
                      <div class="backup-row-copy">
                        <div class="backup-row-title">
                          <span class={`status-pill ${file.kind === 'pre-restore' ? 'tone-warning' : 'tone-neutral'}`}>
                            {backupKindLabel(file.kind)}
                          </span>
                          <span class="backup-file-name">{file.name}</span>
                        </div>
                        <div class="backup-row-meta">
                          {formatBackupDate(file.modifiedAt)} · {formatBytes(file.sizeBytes)}
                        </div>
                      </div>
                    </div>
                    {restorable && (
                      <button
                        type="button"
                        class="btn btn-sm"
                        disabled={busy !== null}
                        onClick={() => void restoreFrom(file.name)}
                      >
                        <IconRestore size={15} aria-hidden="true" />
                        {busy === 'restore' ? 'Restaurando.' : 'Restaurar'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
