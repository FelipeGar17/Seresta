import {
  rememberConfirmedBusiness,
  type RememberedBusiness,
} from './business-resolver.js';
import type { D1Database } from './shared/contracts.js';

interface RememberedBusinessRow {
  business_id: string;
  expires_at: string;
}

export const createCustomerLookupKey = async (
  senderId: string,
  secret: string,
): Promise<string> => {
  const secretBytes = new TextEncoder().encode(secret);
  if (senderId.trim().length === 0) {
    throw new Error('Cannot derive a customer key from an empty sender ID');
  }
  if (secretBytes.length < 32) {
    throw new Error('Customer lookup secret must contain at least 32 bytes');
  }

  const key = await crypto.subtle.importKey(
    'raw',
    secretBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = new Uint8Array(
    await crypto.subtle.sign(
      'HMAC',
      key,
      new TextEncoder().encode(`seresta:last-business:v1:${senderId}`),
    ),
  );
  return `v1_${[...digest]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')}`;
};

const assertCustomerLookupKey = (customerKey: string): void => {
  if (!/^v1_[0-9a-f]{64}$/u.test(customerKey)) {
    throw new Error('Last-business storage requires a v1 pseudonymous key');
  }
};

export class D1LastBusinessStore {
  constructor(private readonly database: D1Database) {}

  async get(
    customerKey: string,
    now: Date,
  ): Promise<RememberedBusiness | undefined> {
    assertCustomerLookupKey(customerKey);
    const row = await this.database
      .prepare(
        'SELECT business_id, expires_at FROM last_business_by_customer WHERE customer_key = ? AND expires_at > ?',
      )
      .bind(customerKey, now.toISOString())
      .first<RememberedBusinessRow>();

    if (!row) return undefined;
    if (
      typeof row.business_id !== 'string' ||
      typeof row.expires_at !== 'string'
    ) {
      throw new Error('D1 returned an invalid last-business record');
    }
    const expiresAt = new Date(row.expires_at);
    if (Number.isNaN(expiresAt.getTime())) {
      throw new Error('D1 returned an invalid last-business record');
    }
    return { businessId: row.business_id, expiresAt };
  }

  async saveConfirmed(
    customerKey: string,
    businessId: string,
    confirmedAt: Date,
  ): Promise<void> {
    assertCustomerLookupKey(customerKey);
    if (!businessId.trim() || Number.isNaN(confirmedAt.getTime())) {
      throw new Error('Cannot remember an invalid confirmed business');
    }
    const remembered = rememberConfirmedBusiness(businessId, confirmedAt);
    const result = await this.database
      .prepare(
        'INSERT INTO last_business_by_customer (customer_key, business_id, updated_at, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT(customer_key) DO UPDATE SET business_id = excluded.business_id, updated_at = excluded.updated_at, expires_at = excluded.expires_at',
      )
      .bind(
        customerKey,
        businessId,
        confirmedAt.toISOString(),
        remembered.expiresAt.toISOString(),
      )
      .run();
    if (!result.success) {
      throw new Error('D1 could not save the confirmed last business');
    }
  }

  async deleteExpired(now: Date): Promise<number> {
    if (Number.isNaN(now.getTime())) {
      throw new Error('Cannot prune last-business records with an invalid date');
    }
    const result = await this.database
      .prepare(
        'DELETE FROM last_business_by_customer WHERE expires_at <= ?',
      )
      .bind(now.toISOString())
      .run();
    if (!result.success) {
      throw new Error('D1 could not delete expired last-business records');
    }
    return result.meta?.changes ?? 0;
  }
}
