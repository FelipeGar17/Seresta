export type WhatsAppRecipient =
  | { kind: 'phone'; value: string }
  | { kind: 'bsuid'; value: string };

const bsuidPattern = /^[A-Z]{2}\.(?:ENT\.)?[A-Za-z0-9]{1,128}$/u;
const numericPhonePattern = /^\+?\d{7,15}$/u;

export const isBusinessScopedUserId = (value: string): boolean =>
  bsuidPattern.test(value);

export const isNumericPhone = (value: string): boolean =>
  numericPhonePattern.test(value);

export const normalizePhoneNumber = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const candidate = value.trim();
  if (!/^\+?[\d\s().-]+$/u.test(candidate)) return undefined;

  const digits = candidate.replace(/\D/gu, '');
  return isNumericPhone(digits) ? digits : undefined;
};

export const parseWhatsAppRecipient = (
  value: string,
): WhatsAppRecipient | undefined => {
  if (isBusinessScopedUserId(value)) return { kind: 'bsuid', value };

  const phone = normalizePhoneNumber(value);
  return phone ? { kind: 'phone', value: phone } : undefined;
};
