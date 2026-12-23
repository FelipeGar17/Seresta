import { motion } from 'motion/react';
import type { ReactNode } from 'react';

export interface SurfaceCardProps {
  title?: string;
  subtitle?: string;
  headerRight?: ReactNode;
  highlighted?: boolean;
  children: ReactNode;
  className?: string;
}

export function SurfaceCard({
  title,
  subtitle,
  headerRight,
  highlighted = false,
  children,
  className = '',
}: SurfaceCardProps) {
  const classes = [
    'surface-card',
    highlighted ? 'surface-card--highlighted' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <motion.section
      className={classes}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      data-motion-widget="surface-card"
    >
      {(title || subtitle || headerRight) && (
        <header className="surface-card-header">
          <div>
            {title && <h3 className="surface-card-title">{title}</h3>}
            {subtitle && <p className="surface-card-subtitle">{subtitle}</p>}
          </div>
          {headerRight && <div>{headerRight}</div>}
        </header>
      )}
      {children}
    </motion.section>
  );
}
