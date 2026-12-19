import type { ComponentChildren } from 'preact';
import { mascotAssetPath } from '../status-copy.js';
import type { Mascot } from '../status-copy.js';

export interface SerestaDialogueCardProps {
  mascot: Mascot;
  /** Clave opcional para disparar la animación de entrada cuando cambia el paso o consejo. */
  poseKey?: string;
  title: string;
  badge?: string;
  message?: string;
  children?: ComponentChildren;
  actions?: ComponentChildren;
  ariaLabel?: string;
}

/**
 * Tarjeta reutilizable de diálogo estilo videojuego con el avatar animado de Seresta.
 * Se comparte entre `SerestaCompanion` (vistas principales) y `FirstRunWizard` (asistente inicial).
 */
export function SerestaDialogueCard(props: SerestaDialogueCardProps) {
  const imgKey = props.poseKey ?? `${props.mascot}-${props.title}`;
  return (
    <aside class="companion-card" aria-label={props.ariaLabel ?? 'Guía de Seresta'}>
      <div class="companion-avatar-stage">
        <img
          key={imgKey}
          class="companion-avatar seresta-float seresta-pop"
          src={mascotAssetPath(props.mascot)}
          alt=""
          aria-hidden="true"
        />
      </div>

      <div class="companion-bubble">
        <div class="companion-bubble-head">
          <span class="companion-title">{props.title}</span>
          {props.badge && <span class="companion-counter">{props.badge}</span>}
        </div>
        {props.message && <p class="companion-text">{props.message}</p>}
        {props.children}
        {props.actions && <div class="companion-actions">{props.actions}</div>}
      </div>
    </aside>
  );
}
