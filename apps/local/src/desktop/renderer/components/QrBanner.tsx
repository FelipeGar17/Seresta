import { IconQrcode } from '@tabler/icons-preact';
import { WhatsAppQrStepsGuide } from './ConnectionGuides.js';

export interface QrBannerProps {
  qrDataUrl: string;
}

export function QrBanner({ qrDataUrl }: QrBannerProps) {
  return (
    <section class="qr-banner" aria-live="polite">
      <div class="qr-banner-head">
        <span>Vincular WhatsApp del negocio</span>
        <span>Acción requerida</span>
      </div>
      <div class="qr-banner-body">
        <div class="qr-steps">
          <div class="surface-card-title">
            <IconQrcode size={20} aria-hidden="true" /> Escanea este código con el teléfono del negocio
          </div>
          <WhatsAppQrStepsGuide compact />
        </div>
        <div class="qr-frame">
          <img src={qrDataUrl} alt="Código QR para vincular WhatsApp" />
        </div>
      </div>
    </section>
  );
}
