import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { parseBusinessConfig } from '../../packages/core/src/config/load-config.js';
import { ConversationCoordinator } from '../../packages/core/src/conversation/coordinator.js';
import { IncomingMessageProcessor } from '../../packages/core/src/messaging/incoming-message-processor.js';
import { MemoryReservationCalendar } from '../../packages/core/src/reservations/memory-reservation-calendar.js';
import type { Reservation } from '../../packages/core/src/types.js';
import { D1IncomingMessageStore } from '../../apps/intermediario/src/d1-incoming-message-store.js';
import {
  D1ConversationStore,
} from '../../apps/intermediario/src/d1-conversation-store.js';
import {
  D1ReservationRepository,
} from '../../apps/intermediario/src/d1-reservation-repository.js';
import type {
  D1Database,
  D1PreparedStatement,
  D1Result,
} from '../../apps/intermediario/src/index.js';

const openDatabases: Database.Database[] = [];

const createD1Database = (): { native: Database.Database; d1: D1Database } => {
  const native = new Database(':memory:');
  openDatabases.push(native);
  for (const migration of [
    '0001_engine_probe_runs.sql',
    '0002_booking_state.sql',
    '0003_incoming_message_queue.sql',
  ]) {
    native.exec(
      readFileSync(
        new URL(
          `../../apps/intermediario/migrations-engine-probe/${migration}`,
          import.meta.url,
        ),
        'utf8',
      ),
    );
  }

  const d1: D1Database = {
    prepare(query) {
      const statement = native.prepare(query);
      let values: (string | number | null)[] = [];
      const prepared: D1PreparedStatement = {
        bind(...boundValues) {
          values = boundValues;
          return prepared;
        },
        async first<T>() {
          return (statement.get(...values) as T | undefined) ?? null;
        },
        async all<T>() {
          return { success: true, results: statement.all(...values) as T[] };
        },
        async run(): Promise<D1Result> {
          const result = statement.run(...values);
          return { success: true, meta: { changes: Number(result.changes) } };
        },
      };
      return prepared;
    },
  };
  return { native, d1 };
};

const business = parseBusinessConfig({
  businessId: 'd1-test-business',
  nombre: 'Barbería D1',
  zonaHoraria: 'America/Bogota',
  whatsappNumero: '+570000000000',
  calendarId: 'synthetic-calendar',
  servicios: [
    {
      id: 'haircut',
      nombre: 'Corte',
      precio: 0,
      duracionMinutos: 30,
      activo: true,
    },
  ],
  barberos: [
    {
      id: 'barber-one',
      nombre: 'Barbero D1',
      activo: true,
      calendarId: 'synthetic-calendar',
    },
  ],
  horariosAtencion: {
    monday: [{ abreA: '08:00', cierraA: '18:00' }],
    tuesday: [{ abreA: '08:00', cierraA: '18:00' }],
    wednesday: [{ abreA: '08:00', cierraA: '18:00' }],
    thursday: [{ abreA: '08:00', cierraA: '18:00' }],
    friday: [{ abreA: '08:00', cierraA: '18:00' }],
    saturday: [{ abreA: '08:00', cierraA: '18:00' }],
    sunday: [{ abreA: '08:00', cierraA: '18:00' }],
  },
});

const makeReservation = (
  id: string,
  startsAt: string,
  barberId = 'barber-one',
): Reservation => ({
  id,
  businessId: business.businessId,
  contactId: 'contact-one',
  whatsappId: 'synthetic-whatsapp',
  customerName: 'Cliente sintético',
  barberId,
  serviceId: 'haircut',
  startsAt: new Date(startsAt),
  endsAt: new Date(new Date(startsAt).getTime() + 30 * 60 * 1000),
  status: 'pending',
  createdAt: new Date('2026-12-09T14:00:00.000Z'),
  updatedAt: new Date('2026-12-09T14:00:00.000Z'),
});

afterEach(() => {
  for (const database of openDatabases.splice(0)) database.close();
});

describe('D1-backed conversation, reservation, and inbox stores', () => {
  it('continues a conversation after rebuilding its coordinator and store', async () => {
    const { d1 } = createD1Database();
    const firstCoordinator = new ConversationCoordinator(
      new D1ConversationStore(d1),
      { now: () => new Date('2026-12-09T15:00:00.000Z') },
    );

    const firstTurn = await firstCoordinator.handleMessage({
      business,
      contactId: 'contact-one',
      whatsappId: 'synthetic-whatsapp',
      messageId: 'message-one',
      receivedAt: new Date('2026-12-09T15:00:00.000Z'),
      message: 'Quiero reservar un corte',
    });
    expect(firstTurn.conversation.data.serviceId).toBe('haircut');

    const restartedCoordinator = new ConversationCoordinator(
      new D1ConversationStore(d1),
      { now: () => new Date('2026-12-09T15:01:00.000Z') },
    );
    const secondTurn = await restartedCoordinator.handleMessage({
      business,
      contactId: 'contact-one',
      whatsappId: 'synthetic-whatsapp',
      messageId: 'message-two',
      receivedAt: new Date('2026-12-09T15:01:00.000Z'),
      message: 'mañana',
    });

    expect(secondTurn.conversation.id).toBe(firstTurn.conversation.id);
    expect(secondTurn.conversation.state).toBe('collecting-time');
    expect(secondTurn.conversation.data).toMatchObject({
      serviceId: 'haircut',
      requestedDate: new Date('2026-12-10T00:00:00.000Z'),
    });
    expect(secondTurn.conversation.messages).toHaveLength(4);
  });

  it('deduplicates queue IDs, preserves FIFO, and clears content after sending', async () => {
    const { native, d1 } = createD1Database();
    const messages = new D1IncomingMessageStore(d1);
    const first = {
      messageId: 'queue-one',
      businessId: business.businessId,
      contactId: 'synthetic-contact',
      whatsappId: 'synthetic-whatsapp',
      customerPhone: '+570000000000',
      body: 'Quiero reservar un corte',
      receivedAt: new Date('2026-12-09T15:00:00.000Z'),
    };

    expect(await messages.enqueue(first)).toBe(true);
    expect(await messages.enqueue(first)).toBe(false);
    expect(
      await messages.enqueue({ ...first, messageId: 'queue-two', body: 'mañana' }),
    ).toBe(true);
    expect(await messages.getNextUndelivered(first.contactId)).toMatchObject({
      messageId: 'queue-one',
      status: 'pending',
      failedAttempts: 0,
    });

    await messages.claim(first.messageId);
    await messages.saveReply(first.messageId, '¿A qué hora?');
    await messages.markSent(first.messageId);
    expect(
      native
        .prepare(
          `SELECT contact_id, whatsapp_id, customer_phone, body, reply, status
           FROM incoming_messages WHERE message_id = ?`,
        )
        .get(first.messageId),
    ).toEqual({
      contact_id: '',
      whatsapp_id: null,
      customer_phone: null,
      body: '',
      reply: null,
      status: 'sent',
    });
    await expect(messages.getNextUndelivered(first.contactId)).resolves.toMatchObject({
      messageId: 'queue-two',
    });
    await messages.claim('queue-two');
    await messages.retry('queue-two');
    await expect(messages.getNextUndelivered(first.contactId)).resolves.toMatchObject({
      messageId: 'queue-two',
      status: 'pending',
      failedAttempts: 1,
    });
    await messages.claim('queue-two');
    await messages.markFailed('queue-two');
    await expect(messages.getNextUndelivered(first.contactId)).resolves.toBeNull();
    await expect(messages.listUndeliveredContactIds()).resolves.toEqual([]);
  });

  it('recovers an interrupted queue item through the shared processor after restart', async () => {
    const { d1 } = createD1Database();
    const messages = new D1IncomingMessageStore(d1);
    const receivedAt = new Date('2026-12-09T15:00:00.000Z');
    await messages.enqueue({
      messageId: 'interrupted-message',
      businessId: business.businessId,
      contactId: 'synthetic-contact',
      whatsappId: 'synthetic-whatsapp',
      body: 'Quiero reservar un corte',
      receivedAt,
    });
    await messages.claim('interrupted-message');

    const replies: Array<{ chatId: string; body: string }> = [];
    const coordinator = new ConversationCoordinator(
      new D1ConversationStore(d1),
      {
        reservations: new D1ReservationRepository(d1),
        calendar: new MemoryReservationCalendar(),
        now: () => receivedAt,
      },
    );
    const restartedProcessor = new IncomingMessageProcessor(
      messages,
      coordinator,
      {
        async sendMessage(chatId, body) {
          replies.push({ chatId, body });
        },
      },
      business,
    );

    await restartedProcessor.recover();

    expect(replies).toEqual([
      {
        chatId: 'synthetic-contact',
        body: '📅 ¿Para qué fecha deseas la cita? Ej.: mañana o viernes.',
      },
    ]);
    await expect(
      messages.getNextUndelivered('synthetic-contact'),
    ).resolves.toBeNull();
    await expect(
      new D1ConversationStore(d1).getByContact(
        business.businessId,
        'synthetic-contact',
        receivedAt,
      ),
    ).resolves.toMatchObject({
      data: { serviceId: 'haircut' },
      state: 'collecting-date',
    });
  });

  it('persists reservations and atomically rejects an overlapping barber slot', async () => {
    const { d1 } = createD1Database();
    const firstStore = new D1ReservationRepository(d1);
    const startsAt = '2026-12-10T15:00:00.000Z';
    const first = makeReservation('reservation-one', startsAt);
    expect(await firstStore.createPendingIfAvailable(first)).toBe(true);

    const afterRestart = new D1ReservationRepository(d1);
    await expect(afterRestart.getById(first.id)).resolves.toMatchObject({
      ...first,
      startsAt: first.startsAt,
      endsAt: first.endsAt,
      createdAt: first.createdAt,
      updatedAt: first.updatedAt,
    });
    expect(await afterRestart.createPendingIfAvailable(first)).toBe(true);
    expect(
      await afterRestart.createPendingIfAvailable({
        ...first,
        endsAt: new Date(first.endsAt.getTime() + 30 * 60 * 1000),
      }),
    ).toBe(false);

    const conflicting = makeReservation('reservation-two', startsAt);
    const differentBarber = makeReservation(
      'reservation-three',
      startsAt,
      'barber-two',
    );
    const outcomes = await Promise.all([
      afterRestart.createPendingIfAvailable(conflicting),
      afterRestart.createPendingIfAvailable(differentBarber),
    ]);
    expect(outcomes).toEqual([false, true]);
    await expect(
      afterRestart.listBlockingAppointments(
        business.businessId,
        new Date('2026-12-10T14:30:00.000Z'),
        new Date('2026-12-10T16:00:00.000Z'),
      ),
    ).resolves.toHaveLength(2);
  });

  it('deletes only stale pending rows and reports missing updates', async () => {
    const { d1 } = createD1Database();
    const reservations = new D1ReservationRepository(d1);
    const stalePending = makeReservation(
      'stale-pending',
      '2026-12-10T15:00:00.000Z',
    );
    const confirmed: Reservation = {
      ...makeReservation('confirmed', '2026-12-10T16:00:00.000Z'),
      status: 'confirmed',
    };
    await reservations.create(stalePending);
    await reservations.create(confirmed);

    expect(
      await reservations.deleteStalePendingBefore(
        new Date('2026-12-09T15:00:00.000Z'),
      ),
    ).toBe(1);
    await expect(reservations.getById('stale-pending')).resolves.toBeNull();
    await expect(reservations.getById('confirmed')).resolves.toMatchObject({
      status: 'confirmed',
    });
    await expect(
      reservations.update(confirmed),
    ).resolves.toBeUndefined();
    await expect(
      reservations.update({ ...confirmed, id: 'missing' }),
    ).rejects.toThrow('does not exist');
  });
});
