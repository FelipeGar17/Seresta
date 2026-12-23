import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode } from 'react';

export interface SceneStageProps {
  /** Muestra la escena de entrada animada con el avatar en vez de un spinner genérico. */
  showIntroCurtain: boolean;
  introMessage?: string;
  /** Clave de la ruta/vista actual para disparar transiciones de escena suaves. */
  sceneKey: string;
  children: ReactNode;
}

export function SceneStage({
  showIntroCurtain,
  introMessage = 'Preparando el escenario de Seresta para tu visita…',
  sceneKey,
  children,
}: SceneStageProps) {
  return (
    <>
      <AnimatePresence>
        {showIntroCurtain && (
          <motion.div
            key="seresta-intro-curtain"
            className="scene-intro-backdrop"
            initial={{ opacity: 1 }}
            exit={{
              opacity: 0,
              scale: 1.03,
              transition: { duration: 0.45, ease: 'easeInOut' },
            }}
            data-motion-slot="landing-intro-curtain"
          >
            <motion.img
              src="/assets/seresta-saludo.webp"
              alt="Seresta te da la bienvenida"
              className="scene-intro-avatar"
              initial={{ scale: 0.72, y: 18, opacity: 0 }}
              animate={{ scale: 1, y: [0, -6, 0], opacity: 1 }}
              transition={{
                scale: { type: 'spring', stiffness: 280, damping: 20 },
                y: { repeat: Infinity, duration: 2.2, ease: 'easeInOut' },
              }}
            />
            <motion.div
              className="scene-intro-bubble"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.12, duration: 0.3 }}
            >
              <strong style={{ display: 'block', marginBottom: '0.25rem' }}>
                Bienvenido a Seresta
              </strong>
              <span style={{ fontSize: '0.9rem', opacity: 0.92 }}>
                {introMessage}
              </span>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence mode="wait">
        <motion.main
          key={sceneKey}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          data-motion-slot="scene-viewport"
        >
          {children}
        </motion.main>
      </AnimatePresence>
    </>
  );
}
