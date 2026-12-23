import type { ConfiguracionNegocio } from '../../../packages/core/src/types.js';

export const LAST_BUSINESS_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export interface BusinessDirectoryEntry {
  business: ConfiguracionNegocio;
  routingCode: string;
  city: string;
  active: boolean;
}

export interface RememberedBusiness {
  businessId: string;
  expiresAt: Date;
}

export type RoutingCodeMarker =
  | { kind: 'none' }
  | { kind: 'one'; code: string }
  | { kind: 'invalid' };

export type BusinessResolution =
  | {
      kind: 'resolved';
      business: ConfiguracionNegocio;
      source: 'routing-code' | 'name';
    }
  | {
      kind: 'confirmation-required';
      business: ConfiguracionNegocio;
      source: 'city-disambiguation' | 'remembered';
    }
  | {
      kind: 'choose-business';
      candidates: BusinessDirectoryEntry[];
    }
  | { kind: 'conflicting-selection' }
  | { kind: 'invalid-routing-code' }
  | { kind: 'not-found' };

export const normalizeBusinessText = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ')
    .trim();

export const extractRoutingCode = (text: string): RoutingCodeMarker => {
  const markers = [...text.matchAll(/\[local:([^\]]*)\]/giu)];
  if (/\[local:/iu.test(text) && markers.length === 0) {
    return { kind: 'invalid' };
  }
  const codes = markers.map((match) => match[1] ?? '');
  if (codes.some((code) => !/^[a-z0-9_-]+$/iu.test(code))) {
    return { kind: 'invalid' };
  }
  const uniqueCodes = [...new Set(codes.map((code) => code.toUpperCase()))];
  if (uniqueCodes.length > 1) return { kind: 'invalid' };
  const code = codes[0];
  return code ? { kind: 'one', code } : { kind: 'none' };
};

export const stripRoutingCode = (message: string): string =>
  message
    .replace(/\s*\[local:[a-z0-9_-]+\]\s*/giu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();

const findNameMatches = (
  text: string,
  businesses: BusinessDirectoryEntry[],
): BusinessDirectoryEntry[] => {
  const normalizedText = ` ${normalizeBusinessText(text)} `;
  return businesses.filter(
    (entry) =>
      entry.active &&
      normalizedText.includes(
        ` ${normalizeBusinessText(entry.business.name)} `,
      ),
  );
};

const findSingleCityMatch = (
  text: string,
  matches: BusinessDirectoryEntry[],
): BusinessDirectoryEntry | undefined => {
  const normalizedText = normalizeBusinessText(text);
  const cityMatches = matches.filter((entry) =>
    normalizedText.includes(normalizeBusinessText(entry.city)),
  );
  return cityMatches.length === 1 ? cityMatches[0] : undefined;
};

export const resolveBusiness = (input: {
  message: string;
  businesses: BusinessDirectoryEntry[];
  rememberedBusiness?: RememberedBusiness;
  now: Date;
}): BusinessResolution => {
  const activeBusinesses = input.businesses.filter((entry) => entry.active);
  const routingCode = extractRoutingCode(input.message);
  const nameMatches = findNameMatches(input.message, activeBusinesses);

  if (routingCode.kind === 'invalid') return { kind: 'invalid-routing-code' };

  if (routingCode.kind === 'one') {
    const codedBusinesses = input.businesses.filter(
      (entry) =>
        entry.routingCode.toUpperCase() === routingCode.code,
    );
    if (codedBusinesses.length !== 1 || !codedBusinesses[0]?.active) {
      return { kind: 'invalid-routing-code' };
    }
    const codedBusiness = codedBusinesses[0];
    const selectedByName =
      nameMatches.length === 1
        ? nameMatches[0]
        : findSingleCityMatch(input.message, nameMatches);
    if (
      selectedByName &&
      selectedByName.business.businessId !== codedBusiness.business.businessId
    ) {
      return { kind: 'conflicting-selection' };
    }
    return {
      kind: 'resolved',
      business: codedBusiness.business,
      source: 'routing-code',
    };
  }

  if (nameMatches.length === 1) {
    const [match] = nameMatches;
    if (!match) return { kind: 'not-found' };
    return { kind: 'resolved', business: match.business, source: 'name' };
  }

  if (nameMatches.length > 1) {
    const match = findSingleCityMatch(input.message, nameMatches);
    if (match) {
      return {
        kind: 'confirmation-required',
        business: match.business,
        source: 'city-disambiguation',
      };
    }
    return { kind: 'choose-business', candidates: nameMatches };
  }

  const remembered = input.rememberedBusiness;
  if (remembered && remembered.expiresAt.getTime() > input.now.getTime()) {
    const rememberedEntry = activeBusinesses.find(
      (entry) => entry.business.businessId === remembered.businessId,
    );
    if (rememberedEntry) {
      return {
        kind: 'confirmation-required',
        business: rememberedEntry.business,
        source: 'remembered',
      };
    }
  }

  return { kind: 'not-found' };
};

export const rememberConfirmedBusiness = (
  businessId: string,
  confirmedAt: Date,
): RememberedBusiness => ({
  businessId,
  expiresAt: new Date(
    confirmedAt.getTime() + LAST_BUSINESS_RETENTION_MS,
  ),
});
