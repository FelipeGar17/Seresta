import { describe, expect, it } from 'vitest';
import {
  LAST_BUSINESS_RETENTION_MS,
  rememberConfirmedBusiness,
  resolveBusiness,
  type BusinessDirectoryEntry,
} from '../../apps/intermediario/src/business-resolver.js';
import { parseBusinessConfig } from '../../packages/core/src/config/load-config.js';

const makeBusiness = (businessId: string, name: string) =>
  parseBusinessConfig({
    businessId,
    nombre: name,
    zonaHoraria: 'America/Bogota',
    whatsappNumero: '+573000000000',
    calendarId: `calendar-${businessId}`,
    servicios: [
      {
        id: `service-${businessId}`,
        nombre: 'Corte',
        precio: 0,
        duracionMinutos: 30,
        activo: true,
      },
    ],
    horariosAtencion: {
      monday: [{ abreA: '08:00', cierraA: '18:00' }],
    },
  });

const northBusiness = makeBusiness('north', 'Barbería Central');
const southBusiness = makeBusiness('south', 'Barbería Central');
const uniqueBusiness = makeBusiness('unique', 'Barbería Río');
const directory: BusinessDirectoryEntry[] = [
  {
    business: northBusiness,
    routingCode: 'NORTH-7K2',
    city: 'Medellín',
    active: true,
  },
  {
    business: southBusiness,
    routingCode: 'SOUTH-4P9',
    city: 'Bogotá',
    active: true,
  },
  {
    business: makeBusiness('closed', 'Barbería Cerrada'),
    routingCode: 'CLOSED-1A1',
    city: 'Cali',
    active: false,
  },
  {
    business: uniqueBusiness,
    routingCode: 'UNIQUE-6B3',
    city: 'Cali',
    active: true,
  },
];

const now = new Date('2026-11-17T20:00:00.000Z');

describe('Intermediary business resolver', () => {
  it('resolves a valid routing code before considering remembered local', () => {
    const result = resolveBusiness({
      message: 'Quiero agendar [local:NORTH-7K2]',
      businesses: directory,
      rememberedBusiness: {
        businessId: 'south',
        expiresAt: new Date('2026-12-01T00:00:00.000Z'),
      },
      now,
    });

    expect(result).toEqual({
      kind: 'resolved',
      business: northBusiness,
      source: 'routing-code',
    });
  });

  it('rejects routing codes for inactive or unknown businesses', () => {
    const inactive = resolveBusiness({
      message: 'Quiero agendar [local:CLOSED-1A1]',
      businesses: directory,
      rememberedBusiness: {
        businessId: 'north',
        expiresAt: new Date('2026-12-01T00:00:00.000Z'),
      },
      now,
    });
    const unknown = resolveBusiness({
      message: 'Quiero agendar [local:UNKNOWN-9Z9]',
      businesses: directory,
      now,
    });

    expect(inactive).toEqual({ kind: 'invalid-routing-code' });
    expect(unknown).toEqual({ kind: 'invalid-routing-code' });
  });

  it('rejects a routing code duplicated in the business directory', () => {
    const duplicateCode = resolveBusiness({
      message: 'Quiero agendar [local:NORTH-7K2]',
      businesses: [
        ...directory,
        {
          business: makeBusiness('duplicate', 'Otra Barbería'),
          routingCode: 'NORTH-7K2',
          city: 'Pereira',
          active: true,
        },
      ],
      now,
    });

    expect(duplicateCode).toEqual({ kind: 'invalid-routing-code' });
  });

  it('rejects malformed or contradictory routing-code markers', () => {
    const malformed = resolveBusiness({
      message: 'Quiero agendar [local:???]',
      businesses: directory,
      now,
    });
    const contradictory = resolveBusiness({
      message: 'Quiero agendar [local:NORTH-7K2] [local:SOUTH-4P9]',
      businesses: directory,
      now,
    });

    expect(malformed).toEqual({ kind: 'invalid-routing-code' });
    expect(contradictory).toEqual({ kind: 'invalid-routing-code' });
  });

  it('resolves a uniquely named local without a prefilled message', () => {
    const result = resolveBusiness({
      message: 'Quiero agendar en Barbería Río',
      businesses: directory,
      now,
    });

    expect(result).toEqual({
      kind: 'resolved',
      business: uniqueBusiness,
      source: 'name',
    });
  });

  it('asks the customer to confirm the city-disambiguated local', () => {
    const result = resolveBusiness({
      message: 'Quiero agendar en Barbería Central de Medellín',
      businesses: directory,
      now,
    });

    expect(result).toEqual({
      kind: 'confirmation-required',
      business: northBusiness,
      source: 'city-disambiguation',
    });
  });

  it('returns candidates when the local name matches multiple cities', () => {
    const result = resolveBusiness({
      message: 'Quiero agendar en Barbería Central',
      businesses: directory,
      now,
    });

    expect(result).toEqual({
      kind: 'choose-business',
      candidates: directory.slice(0, 2),
    });
  });

  it('does not silently choose when the code conflicts with the named local', () => {
    const result = resolveBusiness({
      message: 'Quiero ir a Barbería Central de Bogotá [local:NORTH-7K2]',
      businesses: directory,
      now,
    });

    expect(result.kind).toBe('conflicting-selection');
  });

  it('lets a routing code disambiguate duplicated business names', () => {
    const result = resolveBusiness({
      message: 'Quiero ir a Barbería Central [local:NORTH-7K2]',
      businesses: directory,
      now,
    });

    expect(result).toEqual({
      kind: 'resolved',
      business: northBusiness,
      source: 'routing-code',
    });
  });

  it('requires confirmation for a remembered local and ignores expired memories', () => {
    const validMemory = resolveBusiness({
      message: 'Quiero agendar',
      businesses: directory,
      rememberedBusiness: {
        businessId: 'south',
        expiresAt: new Date('2026-12-01T00:00:00.000Z'),
      },
      now,
    });
    const expiredMemory = resolveBusiness({
      message: 'Quiero agendar',
      businesses: directory,
      rememberedBusiness: {
        businessId: 'south',
        expiresAt: now,
      },
      now,
    });

    expect(validMemory).toEqual({
      kind: 'confirmation-required',
      business: southBusiness,
      source: 'remembered',
    });
    expect(expiredMemory).toEqual({ kind: 'not-found' });
  });

  it('sets remembered-local expiration to 30 days after a confirmed booking', () => {
    const confirmedAt = new Date('2026-11-17T20:00:00.000Z');
    const memory = rememberConfirmedBusiness('north', confirmedAt);

    expect(memory.businessId).toBe('north');
    expect(memory.expiresAt.getTime() - confirmedAt.getTime()).toBe(
      LAST_BUSINESS_RETENTION_MS,
    );
  });
});
