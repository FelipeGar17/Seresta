import { describe, expect, it } from 'vitest';
import { MemoryReservationCalendar } from '../../../packages/core/src/reservations/memory-reservation-calendar.js';
import type { ConfiguracionNegocio, Reservation } from '../../../packages/core/src/types.js';

const business: ConfiguracionNegocio = {
  businessId: 'business-1',
  name: 'Barbería',
  timezone: 'America/Bogota',
  whatsappNumber: '+573000000000',
  googleCalendarId: 'calendar-ana',
  services: [],
  businessHours: {},
  barbers: [
    {
      id: 'barber-ana',
      name: 'Ana',
      active: true,
      googleCalendarId: 'calendar-ana',
    },
    {
      id: 'barber-luis',
      name: 'Luis',
      active: true,
      googleCalendarId: 'calendar-luis',
    },
  ],
};

const reservation = (
  id: string,
  barberId?: string,
): Reservation => ({
  id,
  businessId: 'business-1',
  contactId: 'contact-1',
  whatsappId: 'contact-1',
  customerName: 'Cliente',
  ...(barberId ? { barberId } : {}),
  serviceId: 'cut-1',
  startsAt: new Date('2026-10-16T20:00:00.000Z'),
  endsAt: new Date('2026-10-16T20:30:00.000Z'),
  status: 'confirmed',
  createdAt: new Date('2026-10-15T15:00:00.000Z'),
  updatedAt: new Date('2026-10-15T15:00:00.000Z'),
});

describe('MemoryReservationCalendar', () => {
  it('solo devuelve reservas del calendario consultado y mantiene bloqueos antiguos', async () => {
    const calendar = new MemoryReservationCalendar();
    await calendar.createReservationEvent(business, reservation('ana', 'barber-ana'));
    await calendar.createReservationEvent(business, reservation('luis', 'barber-luis'));
    await calendar.createReservationEvent(business, reservation('legacy'));

    await expect(
      calendar.listBusyAppointments(
        business,
        new Date('2026-10-16T00:00:00.000Z'),
        new Date('2026-10-17T00:00:00.000Z'),
      ),
    ).resolves.toHaveLength(2);
  });
});
