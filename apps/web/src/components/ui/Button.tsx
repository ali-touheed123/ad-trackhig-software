/**
 * Props:
 * | Prop      | Type                                                   | Default     | Description                     |
 * |-----------|--------------------------------------------------------|-------------|---------------------------------|
 * | variant   | 'primary' \| 'secondary' \| 'ghost' \| 'danger' \| 'icon' | 'primary'   | Visual button style             |
 * | size      | 'sm' \| 'md'                                           | 'md'        | Control height and padding      |
 * | leftIcon  | ReactNode                                              | undefined   | Optional leading icon           |
 * | rightIcon | ReactNode                                              | undefined   | Optional trailing icon          |
 * | loading   | boolean                                                | false       | Disables button & shows spinner |
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'icon';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  loading?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-primary-foreground hover:opacity-90 border border-transparent',
  secondary:
    'bg-surface text-surface-on-surface border border-outline-variant hover:bg-surface-container',
  ghost:
    'bg-transparent text-surface-variant hover:bg-surface-container hover:text-surface-on-surface border border-transparent',
  danger:
    'bg-status-error-bg text-status-error-text border border-transparent hover:opacity-90',
  icon:
    'bg-surface text-surface-variant border border-outline-variant hover:bg-surface-container hover:text-surface-on-surface',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-label-sm',
  md: 'h-8 px-3 text-label-md',
};

export function Button({
  variant = 'primary',
  size = 'md',
  leftIcon,
  rightIcon,
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  const isIconOnly = variant === 'icon';
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center gap-gutter-sm rounded-md font-label transition-colors duration-state ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50 disabled:pointer-events-none',
        variantClasses[variant],
        isIconOnly ? (size === 'sm' ? 'w-7 h-7 p-0' : 'w-8 h-8 p-0') : sizeClasses[size],
        className,
      )}
      {...rest}
    >
      {loading ? (
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : (
        leftIcon
      )}
      {children}
      {!loading && rightIcon}
    </button>
  );
}
