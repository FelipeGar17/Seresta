import { describe, expect, it } from 'vitest';
import { D1LastBusinessStore, createCustomerLookupKey } from '../../spikes/cloudflare-viability/src/last-business-store.js';
import type {
  D1Database,
  D1PreparedStatement,
} from '../../spikes/cloudflare-viability/src/index.js';

interface MemoryRow {
  business_id: string;
  updated_at: string;
  expires_at: string;
}

const createDatabase = () => {
  const rows = new Map<string, MemoryRow>();
  const database: D1Database = {
    prepare(query: string): D1PreparedStatement {
      let values: string[] = [];
      return {
        bind(...boundValues: string[]) {
          values = boundValues;
          return this;
        },
        async first<T>() {
          if (
            query !==
            'SELECT business_id, expires_at FROM last_business_by_customer WHERE customer_key = ? AND expires_at > ?'
          ) {
            throw new Error(`Unexpected SQL in last-business test: ${query}`);
          }
          const [customerKey, now] = values;
          const row = customerKey ? rows.get(customerKey) : undefined;
          if (!row || !now || row.expires_at <= now) return null;
          return {
            business_id: row.business_id,
            expires_at: row.expires_at,
          } as T;
        },
        async all<T>() {
          throw new Error('Unexpected D1 list in last-business test');
        },
        async run() {
          if (
            query.startsWith(
              'INSERT INTO last_business_by_customer (customer_key, business_id, updated_at, expires_at)',
            )
          ) {
            const [customerKey, businessId, updatedAt, expiresAt] = values;
            if (!customerKey || !businessId || !updatedAt || !expiresAt) {
              throw new Error('Expected complete last-business row');
            }
            rows.set(customerKey, {
              business_id: businessId,
              updated_at: updatedAt,
              expires_at: expiresAt,
            });
            return { success: true, meta: { changes: 1 } };
          }
          if (
            query ===
            'DELETE FROM last_business_by_customer WHERE expires_at <= ?'
          ) {
            const [now] = values;
            if (!now) throw new Error('Expected expiry cutoff');
            let deleted = 0;
            for (const [customerKey, row] of rows) {
              if (row.expires_at <= now) {
                rows.delete(customerKey);
                deleted += 1;
              }
            }
            return { success: true, meta: { changes: deleted } };
          }
          throw new Error(`Unexpected SQL in last-business test: ${query}`);
        },
      };
    },
  };
  return { database, rows };
};

describe('D1 last-business memory', () => {
  it('derives a stable keyed pseudonym without exposing the sender ID', async () => {
    const senderId = 'synthetic-sender-42';
    const secret = 'synthetic-secret-with-at-least-thirty-two-bytes';
    const first = await createCustomerLookupKey(senderId, secret);
    const repeated = await createCustomerLookupKey(senderId, secret);
    const rotatedSecret = await createCustomerLookupKey(
      senderId,
      'different-synthetic-secret-with-32-bytes',
    );

    expect(first).toBe(repeated);
    expect(first).not.toContain(senderId);
    expect(rotatedSecret).not.toBe(first);
  });

  it('requires a strong key and a non-empty sender ID', async () => {
    await expect(createCustomerLookupKey('', 'x'.repeat(32))).rejects.toThrow(
      /empty sender ID/i,
    );
    await expect(
      createCustomerLookupKey('synthetic-sender', 'too-short'),
    ).rejects.toThrow(/at least 32 bytes/i);
  });

  it('refuses to persist a raw or malformed sender key', async () => {
    const { database } = createDatabase();
    const store = new D1LastBusinessStore(database);

    await expect(
      store.saveConfirmed(
        'synthetic-sender-42',
        'business-one',
        new Date('2026-11-17T20:00:00.000Z'),
      ),
    ).rejects.toThrow(/pseudonymous key/i);
  });

  it('stores, reads, replaces, and prunes 30-day memories by pseudonymous key', async () => {
    const { database, rows } = createDatabase();
    const store = new D1LastBusinessStore(database);
    const key = await createCustomerLookupKey(
      'synthetic-sender-42',
      'synthetic-secret-with-at-least-thirty-two-bytes',
    );
    const confirmedAt = new Date('2026-11-17T20:00:00.000Z');

    await store.saveConfirmed(key, 'business-one', confirmedAt);
    await expect(
      store.get(key, new Date('2026-12-01T00:00:00.000Z')),
    ).resolves.toEqual({
      businessId: 'business-one',
      expiresAt: new Date('2026-12-17T20:00:00.000Z'),
    });

    await store.saveConfirmed(key, 'business-two', confirmedAt);
    await expect(store.get(key, confirmedAt)).resolves.toEqual({
      businessId: 'business-two',
      expiresAt: new Date('2026-12-17T20:00:00.000Z'),
    });
    expect(rows.size).toBe(1);
    expect([...rows.keys()]).toEqual([key]);

    await expect(
      store.get(key, new Date('2026-12-17T20:00:00.000Z')),
    ).resolves.toBeUndefined();
    await expect(
      store.deleteExpired(new Date('2026-12-17T20:00:00.000Z')),
    ).resolves.toBe(1);
    expect(rows.size).toBe(0);
  });
});
