import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import {
  GUIDE_SCRIPTS,
  type GuideContextKey,
} from '../domain/guide-scripts';
import type { AvatarPose } from '../domain/types';
import { ActionButton } from './ActionButton';
import { StatusBadge } from './StatusBadge';

export interface SerestaAvatarGuideProps {
  contextKey: GuideContextKey;
  /** Permite sobrescribir temporalmente la nube cuando ocurre un evento (ej. guardado exitoso o error). */
  overrideBubble?: {
    pose: AvatarPose;
    title: string;
    message: string;
  } | null;
  onClearOverride?: () => void;
}

const assetForPose = (pose: AvatarPose): string =>
  `/assets/seresta-${pose}.webp`;

export function SerestaAvatarGuide({
  contextKey,
  overrideBubble,
  onClearOverride,
}: SerestaAvatarGuideProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [minimized, setMinimized] = useState(false);

  useEffect(() => {
    setStepIndex(0);
  }, [contextKey]);

  const steps = GUIDE_SCRIPTS[contextKey];
  const currentStep = steps[stepIndex % steps.length] ?? steps[0];

  const activePose = overrideBubble?.pose ?? currentStep.pose;
  const activeTitle = overrideBubble?.title ?? currentStep.speakerTitle;
  const activeMessage = overrideBubble?.message ?? currentStep.dialogue;

  if (minimized && !overrideBubble) {
    return (
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <ActionButton
          variant="secondary"
          size="sm"
          onClick={() => setMinimized(false)}
        >
          Mostrar guía de Seresta
        </ActionButton>
      </div>
    );
  }

  return (
    <aside
      className="avatar-guide-stage"
      aria-label="Guía interactiva de Seresta"
      data-motion-slot="avatar-rpg-guide"
    >
      <div className="avatar-guide-figure">
        <AnimatePresence mode="wait">
          <motion.img
            key={`${contextKey}-${activePose}-${stepIndex}`}
            src={assetForPose(activePose)}
            alt="Avatar de Seresta"
            initial={{ scale: 0.82, opacity: 0, rotate: -4 }}
            animate={{ scale: 1, opacity: 1, rotate: 0, y: [0, -4, 0] }}
            exit={{ scale: 0.88, opacity: 0 }}
            transition={{
              scale: { type: 'spring', stiffness: 340, damping: 20 },
              y: { repeat: Infinity, duration: 2.8, ease: 'easeInOut' },
            }}
          />
        </AnimatePresence>
      </div>

      <motion.div
        key={`${activeTitle}-${stepIndex}`}
        className="avatar-guide-cloud"
        initial={{ opacity: 0, x: -6 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.18 }}
      >
        <div className="avatar-guide-header">
          <span className="avatar-guide-title">{activeTitle}</span>
          {!overrideBubble && steps.length > 1 && (
            <StatusBadge tone="info">
              Guía {(stepIndex % steps.length) + 1} / {steps.length}
            </StatusBadge>
          )}
        </div>
        <p className="avatar-guide-text">{activeMessage}</p>

        <div className="avatar-guide-actions">
          {overrideBubble && onClearOverride ? (
            <ActionButton
              variant="secondary"
              size="sm"
              onClick={onClearOverride}
            >
              Entendido
            </ActionButton>
          ) : (
            <>
              {steps.length > 1 && (
                <ActionButton
                  variant="secondary"
                  size="sm"
                  onClick={() => setStepIndex((i) => (i + 1) % steps.length)}
                >
                  Siguiente consejo →
                </ActionButton>
              )}
              <ActionButton
                variant="ghost"
                size="sm"
                onClick={() => setMinimized(true)}
              >
                Ocultar nube
              </ActionButton>
            </>
          )}
        </div>
      </motion.div>
    </aside>
  );
}
