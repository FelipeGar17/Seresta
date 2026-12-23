import { motion } from 'motion/react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'sm';

export interface ActionButtonProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    'onAnimationStart' | 'onDrag' | 'onDragEnd' | 'onDragStart'
  > {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: ReactNode;
}

export function ActionButton({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  type = 'button',
  children,
  ...rest
}: ActionButtonProps) {
  const isDisabled = disabled || loading;
  const classes = [
    'action-btn',
    `action-btn--${variant}`,
    size === 'sm' ? 'action-btn--sm' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <motion.button
      type={type}
      className={classes}
      disabled={isDisabled}
      whileHover={isDisabled ? undefined : { scale: 1.015 }}
      whileTap={isDisabled ? undefined : { scale: 0.975 }}
      transition={{ type: 'spring', stiffness: 460, damping: 28 }}
      data-motion-widget="action-button"
      {...rest}
    >
      {loading ? 'Procesando…' : children}
    </motion.button>
  );
}
