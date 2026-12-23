import type {
  ConfiguracionNegocio,
  WeeklyBusinessHours,
} from '../../../../packages/core/src/types.js';
import {
  initializeSqliteSchema,
  type SqliteDatabase,
} from './sqlite-schema.js';

const WEEKDAYS: ReadonlyArray<keyof WeeklyBusinessHours> = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
];

export interface StoredBarberScheduleSlot {
  weekday: string;
  slotIndex: number;
  opensAt: string;
  closesAt: string;
}

export interface StoredBarber {
  businessId: string;
  barberId: string;
  name: string;
  active: boolean;
  calendarId?: string;
  archivedAt?: string;
  serviceIds: string[];
  schedules: StoredBarberScheduleSlot[];
}

export interface SyncBusinessCatalogResult {
  barbers: number;
  schedules: number;
  services: number;
  archivedMissing: number;
}

export type DeleteBarberOutcome =
  | { outcome: 'not-found' }
  | { outcome: 'deleted' }
  | { outcome: 'archived'; reason: string };

interface BarberRow {
  business_id: string;
  barber_id: string;
  name: string;
  active: number;
  calendar_id: string | null;
  archived_at: string | null;
}

interface ScheduleRow {
  weekday: string;
  slot_index: number;
  opens_at: string;
  closes_at: string;
}

interface ServiceRow {
  service_id: string;
}

function trimmedOrNull(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function scheduleRowsFor(
  businessHours: WeeklyBusinessHours | undefined,
): Array<{ weekday: string; slotIndex: number; opensAt: string; closesAt: string }> {
  if (!businessHours) return [];
  const rows: Array<{ weekday: string; slotIndex: number; opensAt: string; closesAt: string }> = [];
  for (const weekday of WEEKDAYS) {
    const slots = businessHours[weekday] ?? [];
    slots.forEach((slot, index) => {
      const opensAt = slot.opensAt.trim();
      const closesAt = slot.closesAt.trim();
      if (!opensAt || !closesAt) return;
      rows.push({ weekday, slotIndex: index, opensAt, closesAt });
    });
  }
  return rows;
}

/**
 * Catálogo relacional de barberos en SQLite. `negocio.json` sigue siendo la
 * fuente editable; esta tabla es una proyección operable que permite integridad
 * referencial, historial y bajas seguras sin borrar reservas.
 */
export class SqliteBusinessCatalog {
  constructor(private readonly database: SqliteDatabase) {
    initializeSqliteSchema(database);
  }

  syncFromBusinessConfig(
    business: Pick<ConfiguracionNegocio, 'businessId' | 'barbers'>,
    now: Date = new Date(),
  ): SyncBusinessCatalogResult {
    const timestamp = now.toISOString();
    const barbers = business.barbers ?? [];
    const incomingIds = new Set(barbers.map((barber) => barber.id));
    let schedules = 0;
    let services = 0;

    const sync = this.database.transaction((): SyncBusinessCatalogResult => {
      const upsertBarber = this.database.prepare(
        `INSERT INTO business_barbers (
          business_id, barber_id, name, active, calendar_id, archived_at,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
        ON CONFLICT(business_id, barber_id) DO UPDATE SET
          name = excluded.name,
          active = excluded.active,
          calendar_id = excluded.calendar_id,
          archived_at = NULL,
          updated_at = excluded.updated_at`,
      );
      const clearSchedules = this.database.prepare(
        `DELETE FROM barber_schedules WHERE business_id = ? AND barber_id = ?`,
      );
      const insertSchedule = this.database.prepare(
        `INSERT INTO barber_schedules (
          business_id, barber_id, weekday, slot_index, opens_at, closes_at
        ) VALUES (?, ?, ?, ?, ?, ?)`,
      );
      const clearServices = this.database.prepare(
        `DELETE FROM barber_services WHERE business_id = ? AND barber_id = ?`,
      );
      const insertService = this.database.prepare(
        `INSERT INTO barber_services (business_id, barber_id, service_id)
         VALUES (?, ?, ?)`,
      );

      for (const barber of barbers) {
        upsertBarber.run(
          business.businessId,
          barber.id,
          barber.name,
          barber.active ? 1 : 0,
          trimmedOrNull(barber.googleCalendarId),
          timestamp,
          timestamp,
        );

        clearSchedules.run(business.businessId, barber.id);
        for (const slot of scheduleRowsFor(barber.businessHours)) {
          insertSchedule.run(
            business.businessId,
            barber.id,
            slot.weekday,
            slot.slotIndex,
            slot.opensAt,
            slot.closesAt,
          );
          schedules += 1;
        }

        clearServices.run(business.businessId, barber.id);
        const seenServices = new Set<string>();
        for (const rawServiceId of barber.serviceIds ?? []) {
          const serviceId = rawServiceId.trim();
          if (!serviceId || seenServices.has(serviceId)) continue;
          seenServices.add(serviceId);
          insertService.run(business.businessId, barber.id, serviceId);
          services += 1;
        }
      }

      // Los barberos que desaparecen de la configuración no se borran: se
      // archivan para conservar referencias históricas de reservas.
      let archivedMissing = 0;
      const existing = this.database
        .prepare(
          `SELECT barber_id, archived_at
           FROM business_barbers
           WHERE business_id = ?`,
        )
        .all(business.businessId) as Array<{ barber_id: string; archived_at: string | null }>;
      const archive = this.database.prepare(
        `UPDATE business_barbers
         SET active = 0, archived_at = COALESCE(archived_at, ?), updated_at = ?
         WHERE business_id = ? AND barber_id = ?`,
      );
      for (const row of existing) {
        if (incomingIds.has(row.barber_id)) continue;
        const result = archive.run(timestamp, timestamp, business.businessId, row.barber_id);
        if (Number(result.changes) > 0 && row.archived_at === null) {
          archivedMissing += 1;
        }
      }

      // Asocia el calendario del barbero a reservas históricas que aún no lo
      // tengan y pertenezcan al mismo negocio y barbero (sin adivinar).
      this.database
        .prepare(
          `UPDATE reservations
           SET calendar_id = (
             SELECT bb.calendar_id
             FROM business_barbers bb
             WHERE bb.business_id = reservations.business_id
               AND bb.barber_id = reservations.barber_id
           )
           WHERE business_id = ?
             AND calendar_id IS NULL
             AND barber_id IS NOT NULL
             AND EXISTS (
               SELECT 1 FROM business_barbers bb
               WHERE bb.business_id = reservations.business_id
                 AND bb.barber_id = reservations.barber_id
                 AND bb.calendar_id IS NOT NULL
             )`,
        )
        .run(business.businessId);

      return { barbers: barbers.length, schedules, services, archivedMissing };
    });

    return sync();
  }

  getBarber(businessId: string, barberId: string): StoredBarber | null {
    const row = this.database
      .prepare(
        `SELECT business_id, barber_id, name, active, calendar_id, archived_at
         FROM business_barbers
         WHERE business_id = ? AND barber_id = ?`,
      )
      .get(businessId, barberId) as BarberRow | undefined;
    if (!row) return null;

    const schedules = this.database
      .prepare(
        `SELECT weekday, slot_index, opens_at, closes_at
         FROM barber_schedules
         WHERE business_id = ? AND barber_id = ?
         ORDER BY CASE weekday
           WHEN 'monday' THEN 1 WHEN 'tuesday' THEN 2 WHEN 'wednesday' THEN 3
           WHEN 'thursday' THEN 4 WHEN 'friday' THEN 5 WHEN 'saturday' THEN 6
           WHEN 'sunday' THEN 7 END, slot_index`,
      )
      .all(businessId, barberId) as ScheduleRow[];
    const services = this.database
      .prepare(
        `SELECT service_id
         FROM barber_services
         WHERE business_id = ? AND barber_id = ?
         ORDER BY service_id`,
      )
      .all(businessId, barberId) as ServiceRow[];

    return {
      businessId: row.business_id,
      barberId: row.barber_id,
      name: row.name,
      active: row.active === 1,
      ...(row.calendar_id ? { calendarId: row.calendar_id } : {}),
      ...(row.archived_at ? { archivedAt: row.archived_at } : {}),
      serviceIds: services.map((service) => service.service_id),
      schedules: schedules.map((schedule) => ({
        weekday: schedule.weekday,
        slotIndex: schedule.slot_index,
        opensAt: schedule.opens_at,
        closesAt: schedule.closes_at,
      })),
    };
  }

  listBarbers(businessId: string): StoredBarber[] {
    const rows = this.database
      .prepare(
        `SELECT barber_id
         FROM business_barbers
         WHERE business_id = ?
         ORDER BY barber_id`,
      )
      .all(businessId) as Array<{ barber_id: string }>;
    return rows.flatMap((row) => {
      const barber = this.getBarber(businessId, row.barber_id);
      return barber ? [barber] : [];
    });
  }

  /** Da de baja un barbero conservando su registro histórico y calendario. */
  archiveBarber(businessId: string, barberId: string, now: Date = new Date()): boolean {
    const result = this.database
      .prepare(
        `UPDATE business_barbers
         SET active = 0, archived_at = COALESCE(archived_at, ?), updated_at = ?
         WHERE business_id = ? AND barber_id = ?`,
      )
      .run(now.toISOString(), now.toISOString(), businessId, barberId);
    return Number(result.changes) > 0;
  }

  /**
   * Baja segura: si existen reservas que referencian al barbero, lo archiva en
   * vez de borrarlo. Sin referencias, elimina la fila y las tablas dependientes
   * (horarios y servicios permitidos) se limpian por `ON DELETE CASCADE`.
   */
  deleteBarber(businessId: string, barberId: string, now: Date = new Date()): DeleteBarberOutcome {
    const exists = this.database
      .prepare(
        `SELECT 1 FROM business_barbers WHERE business_id = ? AND barber_id = ?`,
      )
      .get(businessId, barberId);
    if (!exists) return { outcome: 'not-found' };

    const references = this.database
      .prepare(
        `SELECT COUNT(*) AS count
         FROM reservations
         WHERE business_id = ? AND barber_id = ?`,
      )
      .get(businessId, barberId) as { count: number };
    if (references.count > 0) {
      this.archiveBarber(businessId, barberId, now);
      return {
        outcome: 'archived',
        reason: `El barbero tiene ${references.count} reserva(s) referenciada(s); se conserva archivado.`,
      };
    }

    this.database
      .prepare(`DELETE FROM business_barbers WHERE business_id = ? AND barber_id = ?`)
      .run(businessId, barberId);
    return { outcome: 'deleted' };
  }
}
