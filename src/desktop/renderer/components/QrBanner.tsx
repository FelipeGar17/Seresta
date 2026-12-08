import { IconQrcode } from '@tabler/icons-preact';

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
          <p class="view-subtitle">
            1. Abre <strong>WhatsApp</strong> en el celular del negocio.
            <br />
            2. Toca el menú y entra a <strong>Dispositivos vinculados &gt; Vincular un dispositivo</strong>.
            <br />
            3. Apunta la cámara a este recuadro hasta que confirme la conexión.
          </p>
          <p class="field-hint">
            Por seguridad, Seresta genera este código en memoria y nunca lo guarda en disco ni en archivos de registro.
          </p>
        </div>
        <div class="qr-frame">
          <img src={qrDataUrl} alt="Código QR para vincular WhatsApp" />
        </div>
      </div>
    </section>
  );
}
