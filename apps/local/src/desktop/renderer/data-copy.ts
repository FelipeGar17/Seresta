import type {
  BackupFileSummary,
  BackupKind,
  MigrationItemKey,
  MigrationItemSummary,
} from './api.js';

export const MIGRATION_ITEM_COPY: Record<
  MigrationItemKey,
  { title: string; description: string }
> = {
  businessConfigPath: {
    title: 'Configuración del negocio',
    description: 'Nombre, servicios, horarios, equipo y enlaces de calendario.',
  },
  sqliteDatabasePath: {
    title: 'Base de datos local',
    description: 'Citas, conversaciones y bandeja de mensajes pendientes.',
  },
  whatsappAuthDataPath: {
    title: 'Sesión de WhatsApp',
    description: 'La vinculación actual del WhatsApp del negocio en este equipo.',
  },
  googleAuthDir: {
    title: 'Autorización de Google Calendar',
    description: 'Los permisos guardados para consultar y crear eventos.',
  },
};

export function migrationItemDescription(item: MigrationItemSummary): string {
  const base = MIGRATION_ITEM_COPY[item.key];
  const unit = item.kind === 'file' ? 'archivo' : 'archivos';
  const details: string[] = [];
  if (item.kind === 'directory' || item.fileCount !== 1) {
    details.push(`${item.fileCount} ${unit}`);
  }
  if (item.sizeBytes > 0) {
    details.push(formatBytes(item.sizeBytes));
  }
  return details.length > 0 ? `${base.description} (${details.join(' · ')})` : base.description;
}

export function migrationItemTitle(key: MigrationItemKey): string {
  return MIGRATION_ITEM_COPY[key].title;
}

export function summarizeMigrationItems(items: MigrationItemSummary[]): string {
  if (items.length === 0) return 'No había datos pendientes por copiar.';
  return `Se copiaron: ${items.map((item) => migrationItemTitle(item.key)).join(', ')}.`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const formatted = value >= 10 ? value.toFixed(0) : value.toFixed(1);
  return `${formatted.replace('.', ',')} ${units[unitIndex]}`;
}

export const BACKUP_KIND_LABEL: Record<BackupKind, string> = {
  manual: 'Copia local',
  'pre-update': 'Antes de actualizar',
  'pre-restore': 'Antes de restaurar',
  other: 'Copia',
};

export function backupKindLabel(kind: BackupKind): string {
  return BACKUP_KIND_LABEL[kind] ?? 'Copia';
}

export function isRestorableBackupFile(file: Pick<BackupFileSummary, 'name'>): boolean {
  return file.name.endsWith('.seresta-backup.json');
}

export function formatBackupDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('es-CO', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
