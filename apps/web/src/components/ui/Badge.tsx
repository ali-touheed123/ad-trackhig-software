/**
 * Props:
 * | Prop      | Type                                           | Default   | Description                 |
 * |-----------|------------------------------------------------|-----------|-----------------------------|
 * | tone      | 'neutral' \| 'primary' \| 'violet' \| 'teal' \| 'amber' | 'neutral' | Color container tone        |
 * | children  | ReactNode                                      | -         | Badge content               |
 * | className | string                                         | ''        | Additional CSS classes      |
 */
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export type BadgeTone = 'neutral' | 'primary' | 'violet' | 'teal' | 'amber';

export interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

const toneClasses: Record<BadgeTone, string> = {
  neutral: 'bg-surface-container text-surface-variant',
  primary: 'bg-primary-container text-primary-on-container',
  violet: 'bg-violet-container text-violet-on-container',
  teal: 'bg-teal-container text-teal-on-container',
  amber: 'bg-amber-container text-amber-on-container',
};

export function Badge({ tone = 'neutral', children, className }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-full font-label text-label-sm tabular-nums',
        toneClasses[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
