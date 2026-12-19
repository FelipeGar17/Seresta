import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWhatsAppCloudTransport } from '../../spikes/cloudflare-viability/src/whatsapp-cloud-api.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('WhatsApp Cloud API transport', () => {
  it('sends a phone-number recipient using the Graph API "to" field', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>(
      async () => new Response(null, { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const transport = createWhatsAppCloudTransport({
      accessToken: 'test-token',
      phoneNumberId: 'test-phone-id',
      graphApiVersion: 'v27.0',
    });

    await transport.sendMessage('+573001112233', 'Respuesta de prueba');

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(
      'https://graph.facebook.com/v27.0/test-phone-id/messages',
    );
    expect(JSON.parse(String(init?.body))).toMatchObject({
      to: '573001112233',
      messaging_product: 'whatsapp',
      type: 'text',
      text: { body: 'Respuesta de prueba' },
    });
  });

  it('sends a business-scoped user ID using the "recipient" field', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>(
      async () => new Response(null, { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const transport = createWhatsAppCloudTransport({
      accessToken: 'test-token',
      phoneNumberId: 'test-phone-id',
      graphApiVersion: 'v27.0',
    });

    await transport.sendMessage('US.1234567890abc', 'Respuesta de prueba');

    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(JSON.parse(String(init?.body))).toMatchObject({
      recipient: 'US.1234567890abc',
      messaging_product: 'whatsapp',
      type: 'text',
    });
    expect(JSON.parse(String(init?.body))).not.toHaveProperty('to');
  });
});
