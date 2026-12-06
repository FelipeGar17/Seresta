import type { BarberConfig, ConfiguracionNegocio } from '../types.js';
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

export const isBarberChangeRequest = (text: string): boolean => {
  const normalized = normalizeIntent(text);
  return (
    /\b(?:otro|otra)\s+barber[oa]\b/u.test(normalized) ||
    /\b(?:cambiar|cambia|cambiame|cambiemos|modificar|modifica)\b.{0,30}\bbarber[oa]\b/u.test(
      normalized,
    )
  );
};
