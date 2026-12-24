import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryReservationCalendar } from '../../../packages/core/src/reservations/memory-reservation-calendar.js';
import { D1ReservationRepository } from '../../../apps/intermediario/src/d1-reservation-repository.js';
import { createIntermediaryEngine } from '../../../apps/intermediario/src/engine/intermediary-engine.js';
import type {
  D1Database,
  D1PreparedStatement,
  D1Result,
} from '../../../apps/intermediario/src/index.js';
import { handlePortalApiRequest } from '../../../apps/intermediario/src/portal-api/router.js';
import type { PortalEnv } from '../../../apps/intermediario/src/portal-api/types.js';

const migrationPaths = [
  '../../../apps/intermediario/migrations-webhook-staging/0001_webhook_messages.sql',
  '../../../apps/intermediario/migrations-webhook-staging/0002_last_business_memory.sql',
  '../../../apps/intermediario/migrations-webhook-staging/0003_business_directory_and_selection.sql',
  '../../../apps/intermediario/migrations-webhook-staging/0004_live_booking_engine.sql',
  '../../../apps/intermediario/migrations-webhook-staging/20261222_portal_foundation.sql',
];

const openDatabases: Database.Database[] = [];

const createPortalTestEnv = (): {
  native: Database.Database;
  d1: D1Database;
  env: PortalEnv;
} => {
  const native = new Database(':memory:');
  openDatabases.push(native);
  for (const migrationPath of migrationPaths) {
    native.exec(readFileSync(new URL(migrationPath, import.meta.url), 'utf8'));
  }

  const d1: D1Database = {
    prepare(query: string) {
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

  return {
    native,
    d1,
    env: {
      DB: d1,
      PORTAL_SESSION_SECRET: 'synthetic-portal-session-secret-32-chars',
      CENTRAL_WHATSAPP_PUBLIC_NUMBER: '573001112233',
    },
  };
};

const extractCookiePair = (response: Response): string => {
  const setCookie = response.headers.get('set-cookie') ?? '';
  const firstSegment = setCookie.split(';')[0] ?? '';
  expect(firstSegment).toMatch(/^seresta_owner_session=.+/u);
  expect(setCookie).toContain('HttpOnly');
  return firstSegment;
};

afterEach(() => {
  for (const db of openDatabases.splice(0)) {
    db.close();
  }
});

describe('Portal API (Carril B · Fase 3)', () => {
  it('exposes the 3 Seresta modalities and all 7 multi-rubro profiles', async () => {
    const { env } = createPortalTestEnv();
    const res = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/catalog/profiles'),
      env,
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      catalog: {
        modalities: Array<{ id: string }>;
        businessTypes: string[];
      };
    };
    expect(data.catalog.modalities.map((m) => m.id)).toEqual([
      'local',
      'intermediaria',
      'seresta',
    ]);
    expect(data.catalog.businessTypes).toEqual([
      'barberia',
      'peluqueria',
      'unas',
      'estetica',
      'odontologia',
      'consultorio',
      'otro',
    ]);
  });

  it('manages global owner registration, modality switching, login, and logout revocation', async () => {
    const { env } = createPortalTestEnv();

    const registerRes = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: 'Felipe@Seresta.co',
          password: 'ClaveSegura2026!',
          displayName: 'Felipe Propietario',
          phoneE164: '+573001234567',
          preferredModality: 'local',
        }),
      }),
      env,
    );
    expect(registerRes.status).toBe(201);
    const cookie = extractCookiePair(registerRes);
    const registered = (await registerRes.json()) as {
      owner: { email: string; preferredModality: string };
    };
    expect(registered.owner.email).toBe('felipe@seresta.co');
    expect(registered.owner.preferredModality).toBe('local');

    // Cambiar de modalidad en la misma cuenta global (Local -> Intermediaria)
    const switchRes = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/account/modality', {
        method: 'PUT',
        headers: { cookie },
        body: JSON.stringify({ modality: 'intermediaria' }),
      }),
      env,
    );
    expect(switchRes.status).toBe(200);
    const switched = (await switchRes.json()) as {
      owner: {
        preferredModality: string;
        enrollments: Array<{ modality: string }>;
      };
    };
    expect(switched.owner.preferredModality).toBe('intermediaria');
    expect(
      switched.owner.enrollments.map((e) => e.modality).sort(),
    ).toEqual(['intermediaria', 'local']);

    // Cerrar sesión revoca el token en D1
    const logoutRes = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/auth/logout', {
        method: 'POST',
        headers: { cookie },
      }),
      env,
    );
    expect(logoutRes.status).toBe(200);

    const afterLogoutSession = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/auth/session', {
        headers: { cookie },
      }),
      env,
    );
    expect(await afterLogoutSession.json()).toEqual({
      authenticated: false,
      owner: null,
    });
  });

  it('saves a multi-rubro business compatible with Carril A engine and isolates owners server-side', async () => {
    const { d1, env } = createPortalTestEnv();

    // Propietario A (Consultorio odontológico)
    const regA = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: 'odontologia@seresta.co',
          password: 'PasswordOwnerA123',
          displayName: 'Dra. Camila',
          preferredModality: 'intermediaria',
        }),
      }),
      env,
    );
    const cookieA = extractCookiePair(regA);

    const saveA = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/intermediaria/business', {
        method: 'PUT',
        headers: { cookie: cookieA },
        body: JSON.stringify({
          city: 'Medellín',
          active: true,
          routingCode: 'MED-SONRISA-01',
          config: {
            nombre: 'Odontología Sonrisa Viva',
            tipoNegocio: 'odontologia',
            etiquetaProfesional: {
              singular: 'odontólogo',
              plural: 'odontólogos',
            },
            servicios: [
              {
                id: 'limpieza-dental',
                nombre: 'Limpieza dental',
                aliases: ['profilaxis'],
                precio: 95_000,
                duracionMinutos: 45,
                activo: true,
              },
            ],
            barberos: [
              {
                id: 'dra-camila',
                nombre: 'Dra. Camila',
                activo: true,
              },
            ],
            horariosAtencion: {
              monday: [
                { abreA: '08:00', cierraA: '12:00' },
                { abreA: '14:00', cierraA: '18:00' },
              ],
            },
          },
        }),
      }),
      env,
    );

    expect(saveA.status).toBe(200);
    const savedPayloadA = (await saveA.json()) as {
      businessView: {
        businessId: string;
        routingCode: string;
        whatsappShareLink: string;
        effectiveBusinessType: string;
        effectiveStaffLabel: { singular: string; plural: string };
      };
    };
    expect(savedPayloadA.businessView.routingCode).toBe('MED-SONRISA-01');
    expect(savedPayloadA.businessView.effectiveBusinessType).toBe('odontologia');
    expect(savedPayloadA.businessView.effectiveStaffLabel.singular).toBe(
      'odontólogo',
    );
    expect(savedPayloadA.businessView.whatsappShareLink).toContain(
      encodeURIComponent('[local:MED-SONRISA-01]'),
    );

    // Propietario B no puede ver ni sobrescribir el negocio del Propietario A
    const regB = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: 'otro@seresta.co',
          password: 'PasswordOwnerB123',
          displayName: 'Carlos Otro',
        }),
      }),
      env,
    );
    const cookieB = extractCookiePair(regB);

    const readByB = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/intermediaria/business', {
        headers: { cookie: cookieB },
      }),
      env,
    );
    expect(await readByB.json()).toEqual({ businessView: null });

    const hijackAttempt = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/intermediaria/business', {
        method: 'PUT',
        headers: { cookie: cookieB },
        body: JSON.stringify({
          city: 'Bogotá',
          config: {
            businessId: savedPayloadA.businessView.businessId,
            nombre: 'Intento Sobrescritura',
            servicios: [
              {
                id: 'corte',
                nombre: 'Corte',
                precio: 20_000,
                duracionMinutos: 30,
                activo: true,
              },
            ],
            horariosAtencion: {
              monday: [{ abreA: '09:00', cierraA: '17:00' }],
            },
          },
        }),
      }),
      env,
    );
    expect(hijackAttempt.status).toBe(403);

    // Compatibilidad directa con el motor multi-local del Carril A
    const engine = createIntermediaryEngine({
      database: d1,
      calendar: new MemoryReservationCalendar(),
      customerLookupSecret:
        'synthetic-key-secret-with-at-least-thirty-two-bytes',
    });

    const outcome = await engine.handle({
      messageId: 'msg-portal-to-engine-1',
      senderId: '573109998877',
      senderKind: 'phone',
      phoneNumber: '573109998877',
      receivedAt: new Date('2026-12-22T15:00:00.000Z'),
      body: 'Hola, quiero ver servicios [local:MED-SONRISA-01]',
    });

    expect(outcome.kind).toBe('conversation');
    if (outcome.kind === 'conversation') {
      expect(outcome.businessId).toBe(savedPayloadA.businessView.businessId);
      expect(outcome.turn.reply).toMatch(/Limpieza dental/i);
    }
  });

  it('enforces safe staff lifecycle: allows archiving, blocks permanent deletion with future appointments', async () => {
    const { d1, env } = createPortalTestEnv();

    const reg = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          email: 'barberia@seresta.co',
          password: 'PasswordBarber123',
          displayName: 'Mateo Barber',
        }),
      }),
      env,
    );
    const cookie = extractCookiePair(reg);

    const saveRes = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/intermediaria/business', {
        method: 'PUT',
        headers: { cookie },
        body: JSON.stringify({
          city: 'Bogotá',
          config: {
            nombre: 'Barbería Imperial',
            tipoNegocio: 'barberia',
            servicios: [
              {
                id: 'corte',
                nombre: 'Corte clásico',
                precio: 30_000,
                duracionMinutos: 30,
                activo: true,
              },
            ],
            barberos: [
              { id: 'cristian', nombre: 'Cristian', activo: true },
              { id: 'andres', nombre: 'Andrés', activo: true },
            ],
            horariosAtencion: {
              monday: [{ abreA: '09:00', cierraA: '18:00' }],
            },
          },
        }),
      }),
      env,
    );
    const { businessView } = (await saveRes.json()) as {
      businessView: { businessId: string };
    };

    // Crear cita futura confirmada para Cristian
    const reservations = new D1ReservationRepository(d1);
    const futureStart = new Date(Date.now() + 48 * 60 * 60 * 1000);
    const futureEnd = new Date(futureStart.getTime() + 30 * 60 * 1000);
    await reservations.create({
      id: 'res-future-cristian',
      businessId: businessView.businessId,
      contactId: 'customer-1',
      whatsappId: '573001112233',
      customerName: 'Juan Cliente',
      barberId: 'cristian',
      serviceId: 'corte',
      startsAt: futureStart,
      endsAt: futureEnd,
      status: 'confirmed',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // 1. Intento de eliminación permanente con cita futura -> bloqueado 409
    const blockedDelete = await handlePortalApiRequest(
      new Request(
        'https://api.seresta.example/api/intermediaria/staff/cristian',
        {
          method: 'DELETE',
          headers: { cookie },
          body: JSON.stringify({
            confirmIrreversibleRemoval: true,
            deleteGoogleCalendarPermanently: false,
          }),
        },
      ),
      env,
    );
    expect(blockedDelete.status).toBe(409);
    const blockedPayload = (await blockedDelete.json()) as { code: string };
    expect(blockedPayload.code).toBe('staff-has-future-appointments');

    // 2. Archivar (desactivar) a Cristian SÍ está permitido y conserva su registro
    const archiveRes = await handlePortalApiRequest(
      new Request(
        'https://api.seresta.example/api/intermediaria/staff/cristian/status',
        {
          method: 'POST',
          headers: { cookie },
          body: JSON.stringify({ active: false }),
        },
      ),
      env,
    );
    expect(archiveRes.status).toBe(200);

    // 3. Andrés (sin citas futuras) sí puede eliminarse permanentemente con confirmación explícita
    const deleteAndres = await handlePortalApiRequest(
      new Request(
        'https://api.seresta.example/api/intermediaria/staff/andres',
        {
          method: 'DELETE',
          headers: { cookie },
          body: JSON.stringify({
            confirmIrreversibleRemoval: true,
            deleteGoogleCalendarPermanently: false,
          }),
        },
      ),
      env,
    );
    expect(deleteAndres.status).toBe(200);
    const deletePayload = (await deleteAndres.json()) as {
      calendarDecision: string;
      businessView: { business: { barbers: Array<{ id: string }> } };
    };
    expect(deletePayload.calendarDecision).toBe('preserve-calendar');
    expect(deletePayload.businessView.business.barbers.map((b) => b.id)).toEqual(
      ['cristian'],
    );
  });

  it('runs free-text public demo chat against the real ConversationCoordinator without external calls', async () => {
    const { env } = createPortalTestEnv();

    const firstRes = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/demo/chat', {
        method: 'POST',
        body: JSON.stringify({
          businessType: 'odontologia',
          message: '¿Qué servicios tienen?',
          history: [],
        }),
      }),
      env,
    );
    expect(firstRes.status).toBe(200);
    const firstData = (await firstRes.json()) as {
      turn: { businessType: string; reply: string };
    };
    expect(firstData.turn.businessType).toBe('odontologia');
    expect(firstData.turn.reply).toMatch(/Limpieza dental|Valoración/i);

    const secondRes = await handlePortalApiRequest(
      new Request('https://api.seresta.example/api/demo/chat', {
        method: 'POST',
        body: JSON.stringify({
          businessType: 'odontologia',
          message: 'Quiero agendar una valoración',
          history: [{ role: 'user', text: '¿Qué servicios tienen?' }],
        }),
      }),
      env,
    );
    expect(secondRes.status).toBe(200);
    const secondData = (await secondRes.json()) as {
      turn: { reply: string; state: string };
    };
    expect(secondData.turn.reply).toMatch(/odontólogo|fecha|día/i);
  });
});
