/**
 * Props:
 * | Prop        | Type      | Default     | Description                     |
 * |-------------|-----------|-------------|---------------------------------|
 * | icon        | string    | 'inbox'     | Material Symbols icon name      |
 * | title       | string    | -           | Short heading                   |
 * | description | string    | -           | Explanation of missing state    |
 * | action      | ReactNode | undefined   | Primary CTA button              |
 * | tone        | 'primary' \| 'neutral' | 'neutral' | Icon container color     |
 */
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Icon } from './Icon';

export interface EmptyStateProps {
  icon?: string;
  title: string;
  description: string;
  action?: ReactNode;
  tone?: 'primary' | 'neutral';
  className?: string;
}

export function EmptyState({
  icon = 'inbox',
  title,
  description,
  action,
  tone = 'neutral',
  className,
}: EmptyStateProps) {
  return (
    <article
      className={cn(
        'bg-surface border border-outline-variant rounded p-gutter-2xl flex flex-col items-center text-center justify-center gap-gutter-md',
        className,
      )}
    >
      <div
        className={cn(
          'w-11 h-11 rounded-full flex items-center justify-center',
          tone === 'primary'
            ? 'bg-primary-container text-primary-on-container'
            : 'bg-surface-container text-surface-variant',
        )}
      >
        <Icon name={icon} className="text-headline-lg" />
      </div>
      <div className="flex flex-col gap-gutter-xs max-w-xs">
        <h3 className="font-headline text-headline-md text-surface-on-surface">{title}</h3>
        <p className="font-body text-body-sm text-surface-variant text-pretty">{description}</p>
      </div>
      {action}
    </article>
  );
}
