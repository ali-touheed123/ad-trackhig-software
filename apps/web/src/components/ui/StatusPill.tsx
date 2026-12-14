/**
 * Props:
 * | Prop      | Type                                             | Default | Description                  |
 * |-----------|--------------------------------------------------|---------|------------------------------|
 * | status    | 'active' \| 'paused' \| 'pending' \| 'error' \| 'info' | -       | Semantic status variant      |
 * | label     | string                                           | status  | Optional display label       |
 * | dot       | boolean                                          | true    | Show leading status dot      |
 * | className | string                                           | ''      | Additional CSS classes       |
 */
import { cn } from '../../lib/cn';

export type StatusKind = 'active' | 'paused' | 'pending' | 'error' | 'info';

export interface StatusPillProps {
  status: StatusKind;
  label?: string;
  dot?: boolean;
  className?: string;
}

const statusClasses: Record<StatusKind, string> = {
  active: 'bg-status-active-bg text-status-active-text',
  paused: 'bg-status-paused-bg text-status-paused-text',
  pending: 'bg-status-pending-bg text-status-pending-text',
  error: 'bg-status-error-bg text-status-error-text',
  info: 'bg-status-info-bg text-status-info-text',
};

export function StatusPill({ status, label, dot = true, className }: StatusPillProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-gutter-sm py-0.5 rounded-full font-label text-label-sm capitalize',
        statusClasses[status],
        className,
      )}
    >
      {dot && <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" />}
      <span>{label ?? status}</span>
    </span>
  );
}
