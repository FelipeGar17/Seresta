import { IconX } from '@tabler/icons-preact';
import { useEffect } from 'preact/hooks';

export interface CelebrationState {
  id: number;
  title: string;
  subtitle: string;
}

export interface CelebrationOverlayProps {
  celebration: CelebrationState | null;
  onDismiss(): void;
}

/**
 * Escena corta de celebración con `seresta-celebracion.webm`.
 * Se desmonta por completo al terminar los ~4 s del clip para liberar GPU/CPU.
 */
export function CelebrationOverlay({ celebration, onDismiss }: CelebrationOverlayProps) {
  useEffect(() => {
    if (!celebration) return;
    const timer = window.setTimeout(onDismiss, 4700);
    return () => window.clearTimeout(timer);
  }, [celebration, onDismiss]);

  if (!celebration) return null;

  return (
    <div
      key={celebration.id}
      class="celebration-card"
      role="status"
      aria-live="polite"
    >
      <div class="celebration-video-frame">
        <video
          class="celebration-video"
          src="./assets/seresta-celebracion.webm"
          poster="./assets/seresta-celebracion.webp"
          autoplay
          muted
          playsinline
          onEnded={onDismiss}
        />
      </div>

      <div class="celebration-copy">
        <div class="celebration-badge">¡Excelente!</div>
        <strong class="celebration-title">{celebration.title}</strong>
        <span class="celebration-sub">{celebration.subtitle}</span>
      </div>

      <button
        type="button"
        class="celebration-close"
        aria-label="Cerrar animación de celebración"
        onClick={onDismiss}
      >
        <IconX size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
