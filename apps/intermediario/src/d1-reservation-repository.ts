import type { Identifier, Reservation } from '../../../packages/core/src/types.js';
import {
  isSamePendingReservation,
  type ReservationRepository,
} from '../../../packages/core/src/reservations/reservation-repository.js';
import type { D1Database } from './shared/contracts.js';

type SerializedReservation = Omit<
  Reservation,
  'startsAt' | 'endsAt' | 'createdAt' | 'updatedAt' | 'cancelledAt'
> & {
  startsAt: string;
  endsAt: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt?: string;
};

interface ReservationRow {
  payload: string;
}

const parseDate = (value: string, field: string): Date => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`D1 returned an invalid reservation ${field}`);
  }
  return date;
};

const decodeReservation = (payload: string): Reservation => {
  let serialized: SerializedReservation;
  try {
    serialized = JSON.parse(payload) as SerializedReservation;
  } catch {
    throw new Error('D1 returned an invalid reservation payload');
  }
  if (typeof serialized !== 'object' || serialized === null) {
    throw new Error('D1 returned an invalid reservation payload');
  }
  const {
    startsAt,
    endsAt,
    createdAt,
    updatedAt,
    cancelledAt,
    ...remainingReservation
  } = serialized;
  return {
    ...remainingReservation,
    startsAt: parseDate(startsAt, 'startsAt'),
    endsAt: parseDate(endsAt, 'endsAt'),
    createdAt: parseDate(createdAt, 'createdAt'),
    updatedAt: parseDate(updatedAt, 'updatedAt'),
    ...(cancelledAt && {
      cancelledAt: parseDate(cancelledAt, 'cancelledAt'),
    }),
  };
};

export class D1ReservationRepository implements ReservationRepository {
  constructor(private readonly database: D1Database) {}

  async create(reservation: Reservation): Promise<Reservation> {
    const result = await this.database
      .prepare(
        `INSERT INTO reservations (
          id, business_id, contact_id, status, starts_at, ends_at, barber_id,
          created_at, cancelled_at, payload
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO NOTHING`,
      )
      .bind(
        reservation.id,
        reservation.businessId,
        reservation.contactId,
        reservation.status,
        reservation.startsAt.toISOString(),
        reservation.endsAt.toISOString(),
        reservation.barberId ?? null,
        reservation.createdAt.toISOString(),
        reservation.cancelledAt?.toISOString() ?? null,
        JSON.stringify(reservation),
      )
      .run();
    if (!result.success) {
      throw new Error('D1 could not create the reservation');
    }
    const existing = await this.getById(reservation.id);
    if (!existing) {
      throw new Error(`Reservation "${reservation.id}" could not be stored`);
    }
    return existing;
  }

  async createPendingIfAvailable(reservation: Reservation): Promise<boolean> {
    if (reservation.status !== 'pending') {
      throw new Error('Only pending reservations can claim an available slot');
    }

    const result = await this.database
      .prepare(
        `INSERT INTO reservations (
          id, business_id, contact_id, status, starts_at, ends_at, barber_id,
          created_at, cancelled_at, payload
        )
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE NOT EXISTS (
          SELECT 1 FROM reservations WHERE id = ?
        )
        AND NOT EXISTS (
          SELECT 1
          FROM reservations
          WHERE business_id = ?
            AND status IN ('pending', 'confirmed')
            AND starts_at < ?
            AND ends_at > ?
            AND (? IS NULL OR barber_id IS NULL OR barber_id = ?)
        )
        ON CONFLICT(id) DO NOTHING`,
      )
      .bind(
        reservation.id,
        reservation.businessId,
        reservation.contactId,
        reservation.status,
        reservation.startsAt.toISOString(),
        reservation.endsAt.toISOString(),
        reservation.barberId ?? null,
        reservation.createdAt.toISOString(),
        reservation.cancelledAt?.toISOString() ?? null,
        JSON.stringify(reservation),
        reservation.id,
        reservation.businessId,
        reservation.endsAt.toISOString(),
        reservation.startsAt.toISOString(),
        reservation.barberId ?? null,
        reservation.barberId ?? null,
      )
      .run();
    if (!result.success) {
      throw new Error('D1 could not claim the pending reservation slot');
    }
    if ((result.meta?.changes ?? 0) > 0) return true;

    const existing = await this.getById(reservation.id);
    return existing !== null && isSamePendingReservation(existing, reservation);
  }

  async getById(id: Identifier): Promise<Reservation | null> {
    const row = await this.database
      .prepare('SELECT payload FROM reservations WHERE id = ?')
      .bind(id)
      .first<ReservationRow>();
    if (!row) return null;
    if (typeof row.payload !== 'string') {
      throw new Error('D1 returned an invalid reservation row');
    }
    return decodeReservation(row.payload);
  }

  async listBlockingAppointments(
    businessId: Identifier,
    from: Date,
    to: Date,
  ): Promise<Reservation[]> {
    const result = await this.database
      .prepare(
        `SELECT payload
         FROM reservations
         WHERE business_id = ?
           AND status IN ('pending', 'confirmed')
           AND starts_at < ?
           AND ends_at > ?
         ORDER BY starts_at`,
      )
      .bind(businessId, to.toISOString(), from.toISOString())
      .all<ReservationRow>();
    if (!result.success || !result.results) {
      throw new Error('D1 could not list blocking reservations');
    }
    return result.results.map(({ payload }) => decodeReservation(payload));
  }

  async listConfirmedByContact(
    businessId: Identifier,
    contactId: Identifier,
    from: Date,
  ): Promise<Reservation[]> {
    const result = await this.database
      .prepare(
        `SELECT payload
         FROM reservations
         WHERE business_id = ?
           AND contact_id = ?
           AND status = 'confirmed'
           AND starts_at > ?
         ORDER BY starts_at`,
      )
      .bind(businessId, contactId, from.toISOString())
      .all<ReservationRow>();
    if (!result.success || !result.results) {
      throw new Error('D1 could not list confirmed reservations');
    }
    return result.results.map(({ payload }) => decodeReservation(payload));
  }

  async update(reservation: Reservation): Promise<void> {
    const result = await this.database
      .prepare(
        `UPDATE reservations
         SET business_id = ?, contact_id = ?, status = ?, starts_at = ?,
             ends_at = ?, barber_id = ?, created_at = ?, cancelled_at = ?,
             payload = ?
         WHERE id = ?`,
      )
      .bind(
        reservation.businessId,
        reservation.contactId,
        reservation.status,
        reservation.startsAt.toISOString(),
        reservation.endsAt.toISOString(),
        reservation.barberId ?? null,
        reservation.createdAt.toISOString(),
        reservation.cancelledAt?.toISOString() ?? null,
        JSON.stringify(reservation),
        reservation.id,
      )
      .run();
    if (!result.success) {
      throw new Error('D1 could not update the reservation');
    }
    if ((result.meta?.changes ?? 0) === 0) {
      throw new Error(`Reservation "${reservation.id}" does not exist`);
    }
  }

  async deleteCancelledBefore(cutoff: Date): Promise<number> {
    const result = await this.database
      .prepare(
        "DELETE FROM reservations WHERE status = 'cancelled' AND cancelled_at < ?",
      )
      .bind(cutoff.toISOString())
      .run();
    if (!result.success) {
      throw new Error('D1 could not delete old cancelled reservations');
    }
    return result.meta?.changes ?? 0;
  }

  async deleteStalePendingBefore(cutoff: Date): Promise<number> {
    const result = await this.database
      .prepare(
        "DELETE FROM reservations WHERE status = 'pending' AND created_at < ?",
      )
      .bind(cutoff.toISOString())
      .run();
    if (!result.success) {
      throw new Error('D1 could not delete stale pending reservations');
    }
    return result.meta?.changes ?? 0;
  }
}
