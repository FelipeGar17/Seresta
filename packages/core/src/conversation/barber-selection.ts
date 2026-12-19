import type { BarberConfig, ConfiguracionNegocio } from '../types.js';
import { getStaffChangeTerms } from '../config/business-profiles.js';
import { normalizeIntent } from '../nlp/normalize.js';

const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

const containsPhrase = (message: string, phrase: string): boolean =>
  new RegExp(
    `(^|[^\\p{Letter}\\p{Number}])${escapeRegExp(phrase)}([^\\p{Letter}\\p{Number}]|$)`,
    'u',
  ).test(message);

export const findMentionedBarbers = (
  text: string,
  business: ConfiguracionNegocio,
): BarberConfig[] => {
  const normalized = normalizeIntent(text);
  const matches = (business.barbers ?? []).filter((barber) => {
    const name = normalizeIntent(barber.name);
    return name.length > 0 && containsPhrase(normalized, name);
  });

  return [...new Map(matches.map((barber) => [barber.id, barber])).values()];
};

export const buildStaffTermGroupPattern = (
  business?: Pick<ConfiguracionNegocio, 'businessType' | 'staffLabel'>,
): string =>
  getStaffChangeTerms(business)
    .sort((left, right) => right.length - left.length)
    .map(escapeRegExp)
    .join('|');

export const mentionsStaffRoleTerm = (
  normalizedText: string,
  business?: Pick<ConfiguracionNegocio, 'businessType' | 'staffLabel'>,
): boolean => {
  const group = buildStaffTermGroupPattern(business);
  if (!group) return false;
  return new RegExp(
    `(^|[^\\p{Letter}\\p{Number}])(?:${group})([^\\p{Letter}\\p{Number}]|$)`,
    'u',
  ).test(normalizedText);
};

export const isBarberChangeRequest = (
  text: string,
  business?: Pick<ConfiguracionNegocio, 'businessType' | 'staffLabel'>,
): boolean => {
  const normalized = normalizeIntent(text);
  const group = buildStaffTermGroupPattern(business);
  if (!group) return false;

  return (
    new RegExp(`\\b(?:otro|otra|diferente)\\s+(?:${group})\\b`, 'u').test(
      normalized,
    ) ||
    new RegExp(
      `\\b(?:cambiar|cambia|cambiame|cambiemos|modificar|modifica)\\b.{0,30}\\b(?:${group})\\b`,
      'u',
    ).test(normalized)
  );
};
