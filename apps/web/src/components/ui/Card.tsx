/**
 * Props:
 * | Prop      | Type      | Default | Description                     |
 * |-----------|-----------|---------|---------------------------------|
 * | title     | string    | -       | Optional card header title      |
 * | subtitle  | string    | -       | Optional card header subtitle   |
 * | action    | ReactNode | -       | Optional header right-side slot |
 * | padded    | boolean   | true    | Apply default card padding      |
 * | className | string    | ''      | Additional CSS classes          |
 */
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface CardProps {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  padded?: boolean;
  className?: string;
  children: ReactNode;
}

export function Card({
  title,
  subtitle,
  action,
  padded = true,
  className,
  children,
}: CardProps) {
  return (
    <section
      className={cn(
        'bg-surface border border-outline-variant rounded shadow-card',
        padded && 'p-gutter-xl',
        className,
      )}
    >
      {(title || subtitle || action) && (
        <header className="flex items-start justify-between gap-gutter-md mb-gutter-lg">
          <div className="min-w-0">
            {title && (
              <h3 className="font-headline text-headline-md text-surface-on-surface truncate">
                {title}
              </h3>
            )}
            {subtitle && (
              <p className="font-body text-body-sm text-surface-variant mt-0.5">{subtitle}</p>
            )}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}
