import type { D1Database } from './shared/contracts.js';

export const BUSINESS_SELECTION_TTL_MS = 10 * 60 * 1000;

export type BusinessSelectionState =
  | { kind: 'choose-city'; businessIds: string[] }
  | { kind: 'confirm'; businessId: string }
  | { kind: 'active'; businessId: string };

export interface BusinessSelectionRecord {
  state: BusinessSelectionState;
  expiresAt: Date;
}

export interface BusinessSelectionStorePort {
  get(
    customerKey: string,
    now: Date,
  ): Promise<BusinessSelectionRecord | undefined>;
  save(
    customerKey: string,
    state: BusinessSelectionState,
    now: Date,
  ): Promise<void>;
  delete(customerKey: string): Promise<void>;
  deleteExpired(now: Date): Promise<number>;
}

interface BusinessSelectionRow {
  state_json: string;
  expires_at: string;
}

const assertCustomerKey = (customerKey: string): void => {
  if (!/^v1_[0-9a-f]{64}$/u.test(customerKey)) {
    throw new Error('Business selection storage requires a v1 pseudonymous key');
  }
};

const validateSelectionState = (
  value: unknown,
): BusinessSelectionState => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('D1 returned an invalid business selection');
  }
  if (!('kind' in value)) {
    throw new Error('D1 returned an invalid business selection');
  }
  const kind = value.kind;
  if (
    kind === 'choose-city' &&
    'businessIds' in value &&
    Array.isArray(value.businessIds)
  ) {
    const businessIds: string[] = [];
    for (const businessId of value.businessIds) {
      if (typeof businessId !== 'string' || businessId.trim().length === 0) {
        throw new Error('D1 returned an invalid business selection');
      }
      businessIds.push(businessId);
    }
    if (businessIds.length > 0) return { kind: 'choose-city', businessIds };
  }
  if (
    (kind === 'confirm' || kind === 'active') &&
    'businessId' in value &&
    typeof value.businessId === 'string' &&
    value.businessId.trim().length > 0
  ) {
    return { kind, businessId: value.businessId };
  }
  throw new Error('D1 returned an invalid business selection');
};

export class D1BusinessSelectionStore implements BusinessSelectionStorePort {
  constructor(private readonly database: D1Database) {}

  async get(
    customerKey: string,
    now: Date,
  ): Promise<BusinessSelectionRecord | undefined> {
    assertCustomerKey(customerKey);
    if (Number.isNaN(now.getTime())) {
      throw new Error('Cannot read business selection with an invalid date');
    }
    const row = await this.database
      .prepare(
        'SELECT state_json, expires_at FROM business_selection_by_customer WHERE customer_key = ? AND expires_at > ?',
      )
      .bind(customerKey, now.toISOString())
      .first<BusinessSelectionRow>();
    if (!row) return undefined;
    if (typeof row.state_json !== 'string' || typeof row.expires_at !== 'string') {
      throw new Error('D1 returned an invalid business selection record');
    }

    let rawState: unknown;
    try {
      rawState = JSON.parse(row.state_json);
    } catch {
      throw new Error('D1 returned an invalid business selection');
    }
    const expiresAt = new Date(row.expires_at);
    if (Number.isNaN(expiresAt.getTime())) {
      throw new Error('D1 returned an invalid business selection expiry');
    }
    return { state: validateSelectionState(rawState), expiresAt };
  }

  async save(
    customerKey: string,
    state: BusinessSelectionState,
    now: Date,
  ): Promise<void> {
    assertCustomerKey(customerKey);
    if (Number.isNaN(now.getTime())) {
      throw new Error('Cannot save business selection with an invalid date');
    }
    const expiresAt = new Date(now.getTime() + BUSINESS_SELECTION_TTL_MS);
    const result = await this.database
      .prepare(
        'INSERT INTO business_selection_by_customer (customer_key, state_json, expires_at) VALUES (?, ?, ?) ON CONFLICT(customer_key) DO UPDATE SET state_json = excluded.state_json, expires_at = excluded.expires_at',
      )
      .bind(
        customerKey,
        JSON.stringify(validateSelectionState(state)),
        expiresAt.toISOString(),
      )
      .run();
    if (!result.success) {
      throw new Error('D1 could not save the business selection');
    }
  }

  async delete(customerKey: string): Promise<void> {
    assertCustomerKey(customerKey);
    const result = await this.database
      .prepare(
        'DELETE FROM business_selection_by_customer WHERE customer_key = ?',
      )
      .bind(customerKey)
      .run();
    if (!result.success) {
      throw new Error('D1 could not delete the business selection');
    }
  }

  async deleteExpired(now: Date): Promise<number> {
    if (Number.isNaN(now.getTime())) {
      throw new Error('Cannot prune business selections with an invalid date');
    }
    const result = await this.database
      .prepare(
        'DELETE FROM business_selection_by_customer WHERE expires_at <= ?',
      )
      .bind(now.toISOString())
      .run();
    if (!result.success) {
      throw new Error('D1 could not delete expired business selections');
    }
    return result.meta?.changes ?? 0;
  }
}
