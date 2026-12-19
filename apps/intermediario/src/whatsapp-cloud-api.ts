import { parseWhatsAppRecipient } from './sender-identity.js';

export interface WhatsAppCloudApiOptions {
  accessToken: string;
  phoneNumberId: string;
  graphApiVersion: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const formatMetaErrorCode = (value: unknown): string | undefined => {
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return String(value);
  }
  return typeof value === 'string' && /^\d{1,10}$/u.test(value)
    ? value
    : undefined;
};

const getSafeMetaErrorCodes = async (
  response: Response,
): Promise<string[]> => {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return [];
  }
  if (!isRecord(payload) || !isRecord(payload.error)) return [];

  const code = formatMetaErrorCode(payload.error.code);
  const subcode = formatMetaErrorCode(payload.error.error_subcode);
  return [
    ...(code ? [`code=${code}`] : []),
    ...(subcode ? [`error_subcode=${subcode}`] : []),
  ];
};

export const createWhatsAppCloudTransport = (
  options: WhatsAppCloudApiOptions,
): { sendMessage(chatId: string, body: string): Promise<void> } => {
  if (!/^v\d+\.\d+$/u.test(options.graphApiVersion)) {
    throw new Error('Meta Graph API version must have the form vNN.N');
  }

  return {
    async sendMessage(chatId, body) {
      const parsedRecipient = parseWhatsAppRecipient(chatId);
      if (!parsedRecipient) {
        throw new Error('Meta WhatsApp recipient has an invalid identifier');
      }
      const recipient =
        parsedRecipient.kind === 'bsuid'
          ? { recipient: parsedRecipient.value }
          : { to: parsedRecipient.value };
      const response = await fetch(
        `https://graph.facebook.com/${options.graphApiVersion}/${options.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${options.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            ...recipient,
            type: 'text',
            text: { body },
          }),
        },
      );
      if (!response.ok) {
        const errorCodes = await getSafeMetaErrorCodes(response);
        const details = errorCodes.length > 0
          ? ` (${errorCodes.join(', ')})`
          : '';
        throw new Error(
          `Meta WhatsApp message request failed with HTTP ${response.status}${details}`,
        );
      }
    },
  };
};
