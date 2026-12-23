import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { ActionButton } from './ActionButton';
import { StatusBadge } from './StatusBadge';
import { SurfaceCard } from './SurfaceCard';

export interface QrShareCardProps {
  businessName: string;
  routingCode: string;
  whatsappShareLink: string;
  whatsappPrefilledText: string;
}

export function QrShareCard({
  businessName,
  routingCode,
  whatsappShareLink,
  whatsappPrefilledText,
}: QrShareCardProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(whatsappShareLink, {
      width: 240,
      margin: 2,
      color: {
        dark: '#1e1b4b',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [whatsappShareLink]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(whatsappShareLink);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  return (
    <SurfaceCard
      title="Enlace oficial wa.me y código QR de tu local"
      subtitle="Tus clientes entran directamente a tu negocio usando tu código público único, sin mezclarse con otros locales."
      headerRight={<StatusBadge tone="info">Código: {routingCode}</StatusBadge>}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '1.25rem',
          alignItems: 'center',
        }}
      >
        <div
          style={{
            padding: '0.75rem',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            background: '#ffffff',
          }}
        >
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`Código QR de WhatsApp para ${businessName}`}
              width={190}
              height={190}
              style={{ display: 'block' }}
            />
          ) : (
            <div style={{ width: 190, height: 190 }} />
          )}
        </div>

        <div style={{ flex: 1, minWidth: 240 }} className="form-stack">
          <div>
            <div className="form-label">Enlace directo para compartir</div>
            <input
              type="text"
              readOnly
              className="form-input"
              value={whatsappShareLink}
              onFocus={(e) => e.currentTarget.select()}
            />
          </div>

          <div>
            <div className="form-label">Mensaje prellenado que verá el cliente</div>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '0.82rem',
                background: 'var(--bg-subtle)',
                padding: '0.55rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              {whatsappPrefilledText}
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
            <ActionButton variant="primary" onClick={handleCopy}>
              {copied ? '¡Enlace copiado!' : 'Copiar enlace wa.me'}
            </ActionButton>
            {qrDataUrl && (
              <a
                href={qrDataUrl}
                download={`QR-Seresta-${routingCode}.png`}
                className="action-btn action-btn--secondary"
                style={{ textDecoration: 'none' }}
              >
                Descargar QR (.png)
              </a>
            )}
          </div>
        </div>
      </div>
    </SurfaceCard>
  );
}
