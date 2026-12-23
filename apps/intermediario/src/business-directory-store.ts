import type { ConfiguracionNegocio } from '../../../packages/core/src/types.js';
import type { D1Database } from './shared/contracts.js';
import type { BusinessDirectoryEntry } from './business-resolver.js';

export interface BusinessDirectoryPort {
  listActive(): Promise<BusinessDirectoryEntry[]>;
  findActiveByRoutingCode(
    routingCode: string,
  ): Promise<BusinessDirectoryEntry | undefined>;
}

export interface BusinessConfigCodec {
  serialize(business: ConfiguracionNegocio): string;
  parse(serialized: string): ConfiguracionNegocio;
}

interface BusinessDirectoryRow {
  business_id: string;
  routing_code: string;
  city: string;
  active: number;
  config_json: string;
}

const isNonEmptyString = (value: string): boolean =>
  value.trim().length > 0;

const assertDirectoryEntry = (entry: BusinessDirectoryEntry): void => {
  if (
    typeof entry.active !== 'boolean' ||
    !isNonEmptyString(entry.business.businessId) ||
    !/^[a-z0-9_-]+$/iu.test(entry.routingCode) ||
    !isNonEmptyString(entry.city)
  ) {
    throw new Error('Business directory entry has invalid identifiers');
  }
};

const decodeActiveDirectoryRow = (
  row: BusinessDirectoryRow,
  businessConfigCodec: BusinessConfigCodec,
): BusinessDirectoryEntry => {
  if (
    typeof row.business_id !== 'string' ||
    typeof row.routing_code !== 'string' ||
    typeof row.city !== 'string' ||
    row.active !== 1 ||
    typeof row.config_json !== 'string'
  ) {
    throw new Error('D1 returned an invalid business directory record');
  }

  let business: ConfiguracionNegocio;
  try {
    business = businessConfigCodec.parse(row.config_json);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Business "${row.business_id}" has invalid stored configuration: ${detail}`,
    );
  }
  if (business.businessId !== row.business_id) {
    throw new Error(
      `Business directory ID does not match configuration for "${row.business_id}"`,
    );
  }
  const entry = {
    business,
    routingCode: row.routing_code,
    city: row.city,
    active: true,
  };
  assertDirectoryEntry(entry);
  return entry;
};

export class D1BusinessDirectoryStore implements BusinessDirectoryPort {
  constructor(
    private readonly database: D1Database,
    private readonly businessConfigCodec: BusinessConfigCodec,
  ) {}

  async listActive(): Promise<BusinessDirectoryEntry[]> {
    const result = await this.database
      .prepare(
        'SELECT business_id, routing_code, city, active, config_json FROM business_directory WHERE active = 1 ORDER BY city, business_id',
      )
      .all<BusinessDirectoryRow>();
    if (!result.success || !result.results) {
      throw new Error('D1 could not list active businesses');
    }

    return result.results.map((row) =>
      decodeActiveDirectoryRow(row, this.businessConfigCodec),
    );
  }

  async findActiveByRoutingCode(
    routingCode: string,
  ): Promise<BusinessDirectoryEntry | undefined> {
    if (!/^[a-z0-9_-]+$/iu.test(routingCode)) {
      throw new Error('Business routing code is invalid');
    }
    const candidates = [
      ...new Set([
        routingCode,
        routingCode.toUpperCase(),
        routingCode.toLowerCase(),
      ]),
    ];
    for (const candidate of candidates) {
      const result = await this.database
        .prepare(
          'SELECT business_id, routing_code, city, active, config_json FROM business_directory WHERE routing_code = ? AND active = 1 LIMIT 1',
        )
        .bind(candidate)
        .first<BusinessDirectoryRow>();
      if (result) {
        return decodeActiveDirectoryRow(result, this.businessConfigCodec);
      }
    }
    return undefined;
  }

  async save(entry: BusinessDirectoryEntry): Promise<void> {
    assertDirectoryEntry(entry);
    if (entry.business.businessId !== entry.business.businessId.trim()) {
      throw new Error('Business ID must not contain surrounding whitespace');
    }
    const configJson = this.businessConfigCodec.serialize(entry.business);
    if (typeof configJson !== 'string' || configJson.trim().length === 0) {
      throw new Error('Business configuration codec returned an empty value');
    }
    try {
      JSON.parse(configJson);
    } catch {
      throw new Error('Business configuration codec returned invalid JSON');
    }
    const parsedBusiness = this.businessConfigCodec.parse(configJson);
    if (parsedBusiness.businessId !== entry.business.businessId) {
      throw new Error(
        'Business configuration codec changed the directory business ID',
      );
    }
    const result = await this.database
      .prepare(
        'INSERT INTO business_directory (business_id, routing_code, city, active, config_json, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(business_id) DO UPDATE SET routing_code = excluded.routing_code, city = excluded.city, active = excluded.active, config_json = excluded.config_json, updated_at = excluded.updated_at',
      )
      .bind(
        entry.business.businessId,
        entry.routingCode,
        entry.city,
        entry.active ? '1' : '0',
        configJson,
        new Date().toISOString(),
      )
      .run();
    if (!result.success) {
      throw new Error('D1 could not save the business directory record');
    }
  }
}
