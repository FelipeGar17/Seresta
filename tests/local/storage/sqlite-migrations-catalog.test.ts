import Database from 'better-sqlite3';
import { existsSync, readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SQLITE_SCHEMA_VERSION,
  openSqliteStorage,
  type SqliteStorage,
} from '../../../apps/local/src/storage/sqlite-storage.js';
import { checkSqliteForeignKeys } from '../../../apps/local/src/storage/sqlite-schema.js';
import type {
  ConfiguracionNegocio,
  Reservation,
} from '../../../packages/core/src/types.js';

const openedStorages: SqliteStorage[] = [];
const temporaryDirectories: string[] = [];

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

const createDatabasePath = async (): Promise<string> => {
  const directory = await mkdtemp(join(tmpdir(), 'appointments-migration-'));
  temporaryDirectories.push(directory);
  return join(directory, 'appointments.sqlite');
};

const openStorage = (path: string): SqliteStorage => {
  const storage = openSqliteStorage(path);
  openedStorages.push(storage);
  return storage;
};

const reservation = (overrides: Partial<Reservation> = {}): Reservation => ({
  id: 'reservation-1',
  businessId: 'business-1',
  contactId: 'contact-1',
  whatsappId: 'contact-1@lid',
  customerName: 'Carlos',
  serviceId: 'corte',
  startsAt: new Date('2026-10-16T20:00:00.000Z'),
  endsAt: new Date('2026-10-16T20:30:00.000Z'),
  status: 'confirmed',
  createdAt: new Date('2026-10-15T15:00:00.000Z'),
  updatedAt: new Date('2026-10-15T15:00:00.000Z'),
  ...overrides,
});

const businessConfig = (
  overrides: Partial<ConfiguracionNegocio> = {},
): ConfiguracionNegocio => ({
  businessId: 'business-1',
  name: 'Barbería El Corte',
  timezone: 'America/Bogota',
  whatsappNumber: '573001112233',
  googleCalendarId: 'principal@group.calendar.google.com',
  services: [
    {
      id: 'corte',
      businessId: 'business-1',
      name: 'Corte',
      price: 25000,
      durationMinutes: 30,
      active: true,
    },
  ],
  barbers: [
    {
      id: 'carlos',
      name: 'Carlos',
      active: true,
      googleCalendarId: 'cal-carlos@group.calendar.google.com',
      serviceIds: ['corte', 'corte'],
      businessHours: {
        monday: [
          { opensAt: '09:00', closesAt: '12:00' },
          { opensAt: '14:00', closesAt: '19:00' },
        ],
      },
    },
  ],
  ...overrides,
});

function createV1Database(path: string): void {
  const database = new Database(path);
  database.exec(`
    CREATE TABLE conversations (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL,
      contact_id TEXT NOT NULL,
      state TEXT NOT NULL,
      expires_at TEXT,
      updated_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );
    CREATE TABLE reservations (
      id TEXT PRIMARY KEY,
      business_id TEXT NOT NULL,
      contact_id TEXT NOT NULL,
      status TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      cancelled_at TEXT,
      payload TEXT NOT NULL
    );
    CREATE TABLE whatsapp_inbox (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id TEXT NOT NULL UNIQUE,
      business_id TEXT NOT NULL,
      contact_id TEXT NOT NULL,
      whatsapp_id TEXT,
      customer_phone TEXT,
      body TEXT NOT NULL,
      received_at TEXT NOT NULL,
      status TEXT NOT NULL,
      reply TEXT,
      failed_attempts INTEGER NOT NULL DEFAULT 0
    );
    PRAGMA user_version = 1;
  `);

  const withBarber = reservation({ id: 'legacy-with-barber', barberId: 'carlos' });
  const withoutBarber = reservation({ id: 'legacy-without-barber' });
  const insert = database.prepare(
    `INSERT INTO reservations (id, business_id, contact_id, status, starts_at, cancelled_at, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const item of [withBarber, withoutBarber]) {
    insert.run(
      item.id,
      item.businessId,
      item.contactId,
      item.status,
      item.startsAt.toISOString(),
      item.cancelledAt?.toISOString() ?? null,
      JSON.stringify(item),
    );
  }
  database.close();
}

const reservationRefs = (
  storage: SqliteStorage,
  id: string,
): { barber_id: string | null; calendar_id: string | null } => {
  return storage.database
    .prepare('SELECT barber_id, calendar_id FROM reservations WHERE id = ?')
    .get(id) as { barber_id: string | null; calendar_id: string | null };
};

describe('migraciones SQLite versionadas', () => {
  it('migra una base v1 conservando reservas y sin asignarles barbero por suposición', async () => {
    const path = await createDatabasePath();
    createV1Database(path);

    const storage = openStorage(path);
    expect(SQLITE_SCHEMA_VERSION).toBe(2);
    const version = storage.database.pragma('user_version', { simple: true });
    expect(version).toBe(2);
    expect(checkSqliteForeignKeys(storage.database)).toEqual([]);

    // La reserva que ya tenía barberId lo conserva; la que no lo tenía sigue sin barbero.
    expect(reservationRefs(storage, 'legacy-with-barber').barber_id).toBe('carlos');
    expect(reservationRefs(storage, 'legacy-without-barber').barber_id).toBeNull();
    await expect(storage.reservations.getById('legacy-with-barber')).resolves.toEqual(
      reservation({ id: 'legacy-with-barber', barberId: 'carlos' }),
    );

    const directory = join(path, '..');
    const backups = readdirSync(directory).filter((file) => file.includes('.before-migration-'));
    expect(backups.some((file) => file.endsWith('.bak'))).toBe(true);

    // Reabrir no vuelve a migrar ni duplica datos.
    storage.close();
    openedStorages.splice(openedStorages.indexOf(storage), 1);
    const reopened = openStorage(path);
    expect(reopened.database.pragma('user_version', { simple: true })).toBe(2);
    expect(reopened.businessCatalog.listBarbers('business-1')).toEqual([]);
    const reservations = reopened.database
      .prepare('SELECT id FROM reservations ORDER BY id')
      .all() as Array<{ id: string }>;
    expect(reservations.map((row) => row.id)).toEqual([
      'legacy-with-barber',
      'legacy-without-barber',
    ]);
  });

  it('rechaza una base de datos más nueva que la versión soportada', async () => {
    const path = await createDatabasePath();
    const database = new Database(path);
    database.exec('CREATE TABLE placeholder (id TEXT PRIMARY KEY); PRAGMA user_version = 99;');
    database.close();

    expect(() => openSqliteStorage(path)).toThrow(/más nueva/);
  });
});

describe('catálogo relacional de barberos', () => {
  it('sincroniza barberos, horarios, servicios permitidos y calendario sin duplicar al repetir', async () => {
    const path = await createDatabasePath();
    const storage = openStorage(path);
    const business = businessConfig();

    const first = storage.businessCatalog.syncFromBusinessConfig(business);
    expect(first).toEqual({ barbers: 1, schedules: 2, services: 1, archivedMissing: 0 });

    const second = storage.businessCatalog.syncFromBusinessConfig(business);
    expect(second).toEqual({ barbers: 1, schedules: 2, services: 1, archivedMissing: 0 });

    const barber = storage.businessCatalog.getBarber('business-1', 'carlos');
    expect(barber).toMatchObject({
      businessId: 'business-1',
      barberId: 'carlos',
      name: 'Carlos',
      active: true,
      calendarId: 'cal-carlos@group.calendar.google.com',
      serviceIds: ['corte'],
    });
    expect(barber?.schedules).toEqual([
      { weekday: 'monday', slotIndex: 0, opensAt: '09:00', closesAt: '12:00' },
      { weekday: 'monday', slotIndex: 1, opensAt: '14:00', closesAt: '19:00' },
    ]);
    expect(checkSqliteForeignKeys(storage.database)).toEqual([]);
  });

  it('archiva un barbero con reservas referenciadas y bloquea su borrado físico', async () => {
    const path = await createDatabasePath();
    const storage = openStorage(path);
    storage.businessCatalog.syncFromBusinessConfig(businessConfig());
    await storage.reservations.create(
      reservation({ id: 'with-carlos', barberId: 'carlos' }),
    );

    const result = storage.businessCatalog.deleteBarber(
      'business-1',
      'carlos',
      new Date('2026-12-22T12:00:00.000Z'),
    );
    expect(result.outcome).toBe('archived');
    const archived = storage.businessCatalog.getBarber('business-1', 'carlos');
    expect(archived?.active).toBe(false);
    expect(archived?.archivedAt).toBe('2026-12-22T12:00:00.000Z');
    expect(archived?.calendarId).toBe('cal-carlos@group.calendar.google.com');

    expect(() =>
      storage.database
        .prepare(`DELETE FROM business_barbers WHERE business_id = ? AND barber_id = ?`)
        .run('business-1', 'carlos'),
    ).toThrow(/reservas referenciadas/);
    expect(checkSqliteForeignKeys(storage.database)).toEqual([]);
  });

  it('elimina barbero sin reservas y limpia horarios y servicios por cascada', async () => {
    const path = await createDatabasePath();
    const storage = openStorage(path);
    storage.businessCatalog.syncFromBusinessConfig(
      businessConfig({
        barbers: [
          {
            id: 'mateo',
            name: 'Mateo',
            active: true,
            serviceIds: ['corte'],
            businessHours: {
              tuesday: [{ opensAt: '10:00', closesAt: '18:00' }],
            },
          },
        ],
      }),
    );
    expect(checkSqliteForeignKeys(storage.database)).toEqual([]);

    const result = storage.businessCatalog.deleteBarber('business-1', 'mateo');
    expect(result).toEqual({ outcome: 'deleted' });
    expect(storage.businessCatalog.getBarber('business-1', 'mateo')).toBeNull();
    const schedules = storage.database
      .prepare('SELECT COUNT(*) AS count FROM barber_schedules')
      .get() as { count: number };
    const services = storage.database
      .prepare('SELECT COUNT(*) AS count FROM barber_services')
      .get() as { count: number };
    expect(schedules.count).toBe(0);
    expect(services.count).toBe(0);
    expect(checkSqliteForeignKeys(storage.database)).toEqual([]);
  });

  it('archiva barberos que desaparecen de la configuración y asocia calendario a reservas históricas', async () => {
    const path = await createDatabasePath();
    const storage = openStorage(path);
    await storage.reservations.create(
      reservation({ id: 'historical', barberId: 'carlos' }),
    );
    storage.businessCatalog.syncFromBusinessConfig(businessConfig());
    expect(reservationRefs(storage, 'historical').calendar_id).toBe(
      'cal-carlos@group.calendar.google.com',
    );

    const sync = storage.businessCatalog.syncFromBusinessConfig(
      businessConfig({ barbers: [] }),
    );
    expect(sync.archivedMissing).toBe(1);
    expect(storage.businessCatalog.getBarber('business-1', 'carlos')).toMatchObject({
      active: false,
    });
    // Sigue existiendo el registro histórico y su reserva asociada.
    await expect(storage.reservations.getById('historical')).resolves.not.toBeNull();
  });

  it('guarda la referencia de barbero en reservas nuevas y actualizadas', async () => {
    const path = await createDatabasePath();
    const storage = openStorage(path);
    await storage.reservations.create(
      reservation({ id: 'saved', barberId: 'carlos' }),
    );
    expect(reservationRefs(storage, 'saved').barber_id).toBe('carlos');

    await storage.reservations.update(
      reservation({ id: 'saved', barberId: 'mateo', status: 'cancelled' }),
    );
    expect(reservationRefs(storage, 'saved').barber_id).toBe('mateo');
    expect(existsSync(path)).toBe(true);
  });
});
