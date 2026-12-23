import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  createLocalBackup,
  createPreUpdateBackup,
  exportDataBackup,
  restoreDataBackup,
  validateBackupBundle,
} from '../../../apps/local/src/desktop/main/data-backup.js';
import {
  openSqliteStorage,
  type SqliteStorage,
} from '../../../apps/local/src/storage/sqlite-storage.js';
import type { Reservation } from '../../../packages/core/src/types.js';

const temporaryDirectories: string[] = [];
const openedStorages: SqliteStorage[] = [];

afterEach(async () => {
  for (const storage of openedStorages.splice(0)) {
    storage.close();
  }
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

const makeWorkspace = async () => {
  const root = await mkdtemp(join(tmpdir(), 'seresta-backup-'));
  temporaryDirectories.push(root);
  return {
    root,
    configPath: join(root, 'config', 'negocio.json'),
    databasePath: join(root, 'data', 'appointments.sqlite'),
    backupDir: join(root, 'backups'),
    exportPath: join(root, 'exports', 'mi-copia.seresta-backup.json'),
  };
};

const configV1 = {
  businessId: 'business-1',
  nombre: 'Barbería El Corte',
  zonaHoraria: 'America/Bogota',
  whatsappNumero: '+573001112233',
  calendarId: 'principal@group.calendar.google.com',
  servicios: [
    {
      id: 'corte',
      nombre: 'Corte de cabello',
      precio: 25000,
      duracionMinutos: 30,
      activo: true,
    },
  ],
  horariosAtencion: {
    monday: [{ abreA: '08:00', cierraA: '18:00' }],
  },
};

const reservation = (id: string): Reservation => ({
  id,
  businessId: 'business-1',
  contactId: 'contact-1',
  whatsappId: 'contact-1@lid',
  customerName: 'Carlos',
  barberId: 'carlos',
  serviceId: 'corte',
  startsAt: new Date('2026-12-23T15:00:00.000Z'),
  endsAt: new Date('2026-12-23T15:30:00.000Z'),
  status: 'confirmed',
  createdAt: new Date('2026-12-22T12:00:00.000Z'),
  updatedAt: new Date('2026-12-22T12:00:00.000Z'),
});

async function seedWorkspace(workspace: Awaited<ReturnType<typeof makeWorkspace>>, config: unknown = configV1) {
  await mkdir(join(workspace.root, 'config'), { recursive: true });
  await writeFile(workspace.configPath, `${JSON.stringify(config, null, 2)}\n`);
  const storage = openSqliteStorage(workspace.databasePath);
  openedStorages.push(storage);
  await storage.reservations.create(reservation('r-1'));
  storage.close();
  openedStorages.splice(openedStorages.indexOf(storage), 1);
}

describe('copias de seguridad de datos (backend)', () => {
  it('exporta un paquete consistente y restaura config + SQLite con respaldo previo', async () => {
    const workspace = await makeWorkspace();
    await seedWorkspace(workspace);

    const bundle = await exportDataBackup({
      configPath: workspace.configPath,
      databasePath: workspace.databasePath,
      outputPath: workspace.exportPath,
      now: new Date('2026-12-22T10:00:00.000Z'),
    });
    expect(bundle.format).toBe(BACKUP_FORMAT);
    expect(bundle.version).toBe(BACKUP_FORMAT_VERSION);
    expect(bundle.schemaVersion).toBe(2);
    expect(bundle.createdAt).toBe('2026-12-22T10:00:00.000Z');
    expect(bundle.databaseBase64).toBeTruthy();
    expect(existsSync(workspace.exportPath)).toBe(true);

    // Cambiamos los datos actuales para comprobar la restauración real.
    await writeFile(
      workspace.configPath,
      `${JSON.stringify({ ...configV1, nombre: 'Otro nombre' }, null, 2)}\n`,
    );
    const current = openSqliteStorage(workspace.databasePath);
    openedStorages.push(current);
    await current.reservations.create(
      reservation('r-2'),
    );
    current.close();
    openedStorages.splice(openedStorages.indexOf(current), 1);

    const restored = await restoreDataBackup({
      bundlePath: workspace.exportPath,
      configPath: workspace.configPath,
      databasePath: workspace.databasePath,
      backupDir: workspace.backupDir,
      now: new Date('2026-12-22T11:00:00.000Z'),
    });

    expect(restored.restoredConfigPath).toBe(workspace.configPath);
    expect(restored.restoredDatabasePath).toBe(workspace.databasePath);
    expect(restored.safetyBackupPath).toBeTruthy();
    expect(existsSync(restored.safetyBackupPath ?? '')).toBe(true);

    const restoredConfig = JSON.parse(await readFile(workspace.configPath, 'utf8')) as {
      nombre: string;
    };
    expect(restoredConfig.nombre).toBe('Barbería El Corte');

    const reopened = openSqliteStorage(workspace.databasePath);
    openedStorages.push(reopened);
    await expect(reopened.reservations.getById('r-1')).resolves.not.toBeNull();
    await expect(reopened.reservations.getById('r-2')).resolves.toBeNull();
  });

  it('rechaza paquetes corruptos o de esquema más nuevo sin tocar los datos actuales', async () => {
    const workspace = await makeWorkspace();
    await seedWorkspace(workspace);
    const originalConfig = await readFile(workspace.configPath, 'utf8');

    const badBundlePath = join(workspace.root, 'malo.seresta-backup.json');
    await writeFile(badBundlePath, '{no-json');
    await expect(
      restoreDataBackup({
        bundlePath: badBundlePath,
        configPath: workspace.configPath,
        databasePath: workspace.databasePath,
        backupDir: workspace.backupDir,
      }),
    ).rejects.toThrow(/copia de seguridad/i);

    const futureBundlePath = join(workspace.root, 'futuro.seresta-backup.json');
    await writeFile(
      futureBundlePath,
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: BACKUP_FORMAT_VERSION,
        createdAt: '2026-12-22T10:00:00.000Z',
        schemaVersion: 99,
        config: configV1,
        databaseBase64: null,
      }),
    );
    await expect(
      restoreDataBackup({
        bundlePath: futureBundlePath,
        configPath: workspace.configPath,
        databasePath: workspace.databasePath,
        backupDir: workspace.backupDir,
      }),
    ).rejects.toThrow(/esquema 99/);

    const invalidDatabasePath = join(workspace.root, 'base-mala.seresta-backup.json');
    await writeFile(
      invalidDatabasePath,
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: BACKUP_FORMAT_VERSION,
        createdAt: '2026-12-22T10:00:00.000Z',
        schemaVersion: 2,
        config: configV1,
        databaseBase64: Buffer.from('esto no es sqlite').toString('base64'),
      }),
    );
    await expect(
      restoreDataBackup({
        bundlePath: invalidDatabasePath,
        configPath: workspace.configPath,
        databasePath: workspace.databasePath,
        backupDir: workspace.backupDir,
      }),
    ).rejects.toThrow(/SQLite válido/);

    expect(await readFile(workspace.configPath, 'utf8')).toBe(originalConfig);
    expect(existsSync(workspace.backupDir)).toBe(false);
  });

  it('conserva solo los últimos 5 respaldos locales por prefijo', async () => {
    const workspace = await makeWorkspace();
    await seedWorkspace(workspace);

    const created: string[] = [];
    for (let day = 1; day <= 7; day += 1) {
      const path = await createLocalBackup({
        configPath: workspace.configPath,
        databasePath: workspace.databasePath,
        backupDir: workspace.backupDir,
        prefix: 'pre-update',
        keep: 5,
        now: new Date(`2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`),
      });
      created.push(path);
    }

    const files = (await readdir(workspace.backupDir))
      .filter((file) => file.startsWith('pre-update-'))
      .sort();
    expect(files).toHaveLength(5);
    expect(existsSync(created[0] ?? '')).toBe(false);
    expect(existsSync(created[6] ?? '')).toBe(true);
  });

  it('crea un respaldo previo a actualización restaurable y conserva la BD si falta la config', async () => {
    const workspace = await makeWorkspace();
    await seedWorkspace(workspace);

    const preUpdatePath = await createPreUpdateBackup({
      configPath: workspace.configPath,
      databasePath: workspace.databasePath,
      backupDir: workspace.backupDir,
      keep: 2,
      now: new Date('2026-12-22T09:00:00.000Z'),
    });
    expect(preUpdatePath).toContain('pre-update-');

    // Simula que la configuración actual falta y solo queda la BD.
    await rm(workspace.configPath);
    const result = await restoreDataBackup({
      bundlePath: preUpdatePath,
      configPath: workspace.configPath,
      databasePath: workspace.databasePath,
      backupDir: workspace.backupDir,
      now: new Date('2026-12-22T09:30:00.000Z'),
    });
    expect(result.safetyBackupPath).toContain('pre-restore-');
    expect(existsSync(result.safetyBackupPath ?? '')).toBe(true);
    expect(existsSync(workspace.configPath)).toBe(true);
  });

  it('valida el contrato público del paquete', () => {
    expect(() => validateBackupBundle({ format: 'otra-cosa' })).toThrow(/copia de seguridad/i);
    const valid = validateBackupBundle({
      format: BACKUP_FORMAT,
      version: BACKUP_FORMAT_VERSION,
      createdAt: '2026-12-22T10:00:00.000Z',
      schemaVersion: null,
      config: configV1,
      databaseBase64: null,
    });
    expect(valid.databaseBase64).toBeNull();
  });
});
