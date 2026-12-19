import { describe, expect, it } from 'vitest';
import {
  isBusinessScopedUserId,
  isNumericPhone,
  normalizePhoneNumber,
  parseWhatsAppRecipient,
} from '../../apps/intermediario/src/sender-identity.js';

describe('WhatsApp sender identity', () => {
  it('recognizes standard and parent BSUIDs without accepting malformed IDs', () => {
    expect(isBusinessScopedUserId('US.13491208655302741918')).toBe(true);
    expect(isBusinessScopedUserId('US.ENT.13491208655302741918')).toBe(true);
    expect(isBusinessScopedUserId('us.13491208655302741918')).toBe(false);
    expect(isBusinessScopedUserId('US.not-a-bsuid')).toBe(false);
  });

  it('normalizes valid phone numbers and rejects values outside the supported shape', () => {
    expect(isNumericPhone('+573001112233')).toBe(true);
    expect(isNumericPhone('123456')).toBe(false);
    expect(normalizePhoneNumber('+1 (555) 111-1111')).toBe('15551111111');
    expect(normalizePhoneNumber('not-a-phone')).toBeUndefined();
  });

  it('distinguishes Graph API recipient fields by identifier kind', () => {
    expect(parseWhatsAppRecipient('US.13491208655302741918')).toEqual({
      kind: 'bsuid',
      value: 'US.13491208655302741918',
    });
    expect(parseWhatsAppRecipient('+573001112233')).toEqual({
      kind: 'phone',
      value: '573001112233',
    });
    expect(parseWhatsAppRecipient('contact-123')).toBeUndefined();
  });
});
