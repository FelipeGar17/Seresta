export interface WhatsAppCloudApiOptions {
  accessToken: string;
  phoneNumberId: string;
  graphApiVersion: string;
}

const isBusinessScopedUserId = (value: string): boolean =>
  /^[A-Z]{2}\./u.test(value);

export const createWhatsAppCloudTransport = (
  options: WhatsAppCloudApiOptions,
): { sendMessage(chatId: string, body: string): Promise<void> } => {
  if (!/^v\d+\.\d+$/u.test(options.graphApiVersion)) {
    throw new Error('Meta Graph API version must have the form vNN.N');
  }

  return {
    async sendMessage(chatId, body) {
      const recipient = isBusinessScopedUserId(chatId)
        ? { recipient: chatId }
        : { to: chatId.replace(/^\+/u, '') };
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
        throw new Error(
          `Meta WhatsApp message request failed with HTTP ${response.status}`,
        );
      }
    },
  };
};
