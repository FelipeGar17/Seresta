import { describe, expect, it } from 'vitest';
import {
  backupKindLabel,
  formatBackupDate,
  formatBytes,
  isRestorableBackupFile,
  migrationItemDescription,
  migrationItemTitle,
  summarizeMigrationItems,
} from '../../../apps/local/src/desktop/renderer/data-copy.js';

describe('data-copy helpers', () => {
  it('describe items de migración con conteo/tamaño cuando aplica', () => {
    expect(migrationItemTitle('businessConfigPath')).toBe('Configuración del negocio');
    expect(
      migrationItemDescription({
        key: 'whatsappAuthDataPath',
        kind: 'directory',
        fileCount: 12,
        sizeBytes: 1536,
      }),
    ).toContain('12 archivos');
    expect(
      migrationItemDescription({
        key: 'whatsappAuthDataPath',
        kind: 'directory',
        fileCount: 12,
        sizeBytes: 1536,
      }),
    ).toContain('1,5 KB');
  });

  it('resume la migración con nombres legibles', () => {
    expect(summarizeMigrationItems([])).toBe('No había datos pendientes por copiar.');
    expect(
      summarizeMigrationItems([
        { key: 'businessConfigPath', kind: 'file', fileCount: 1, sizeBytes: 100 },
        { key: 'sqliteDatabasePath', kind: 'file', fileCount: 1, sizeBytes: 2048 },
      ]),
    ).toBe('Se copiaron: Configuración del negocio, Base de datos local.');
  });

  it('formatea bytes y fechas de copia', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1,0 KB');
    expect(formatBytes(10 * 1024 * 1024)).toBe('10 MB');
    expect(formatBackupDate('fecha-invalida')).toBe('fecha-invalida');
    expect(formatBackupDate('2026-12-22T10:30:00.000Z')).toMatch(/2026/);
  });

  it('etiqueta tipos de copia y detecta archivos restaurables', () => {
    expect(backupKindLabel('manual')).toBe('Copia local');
    expect(backupKindLabel('pre-update')).toBe('Antes de actualizar');
    expect(backupKindLabel('pre-restore')).toBe('Antes de restaurar');
    expect(isRestorableBackupFile({ name: 'backup.seresta-backup.json' })).toBe(true);
    expect(isRestorableBackupFile({ name: 'pre-restore-1-database.sqlite' })).toBe(false);
  });
});
