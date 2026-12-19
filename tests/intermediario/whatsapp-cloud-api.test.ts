import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWhatsAppCloudTransport } from '../../apps/intermediario/src/whatsapp-cloud-api.js';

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
      graphApiVersion: 'v25.0',
    });

    await transport.sendMessage('+573001112233', 'Respuesta de prueba');

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(
      'https://graph.facebook.com/v25.0/test-phone-id/messages',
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
      graphApiVersion: 'v25.0',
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

  it('sends a parent BSUID using the "recipient" field', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>(
      async () => new Response(null, { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const transport = createWhatsAppCloudTransport({
      accessToken: 'test-token',
      phoneNumberId: 'test-phone-id',
      graphApiVersion: 'v25.0',
    });

    await transport.sendMessage('US.ENT.1234567890abc', 'Respuesta de prueba');

    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(JSON.parse(String(init?.body))).toMatchObject({
      recipient: 'US.ENT.1234567890abc',
    });
    expect(JSON.parse(String(init?.body))).not.toHaveProperty('to');
  });

  it('rejects invalid recipient identifiers before making a request', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const transport = createWhatsAppCloudTransport({
      accessToken: 'test-token',
      phoneNumberId: 'test-phone-id',
      graphApiVersion: 'v25.0',
    });

    await expect(transport.sendMessage('not-a-recipient', 'test')).rejects
      .toThrow('Meta WhatsApp recipient has an invalid identifier');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('surfaces only numeric Meta error codes from a failed response', async () => {
    const fetchMock = vi.fn<typeof globalThis.fetch>(
      async () =>
        Response.json(
          {
            error: {
              code: 131062,
              error_subcode: 999,
              message: 'do not expose this provider description',
            },
          },
          { status: 400 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const transport = createWhatsAppCloudTransport({
      accessToken: 'test-token',
      phoneNumberId: 'test-phone-id',
      graphApiVersion: 'v25.0',
    });

    await expect(
      transport.sendMessage('US.13491208655302741918', 'test'),
    ).rejects.toThrow(
      'Meta WhatsApp message request failed with HTTP 400 (code=131062, error_subcode=999)',
    );
  });
});
