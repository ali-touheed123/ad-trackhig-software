/**
 * Props:
 * | Prop        | Type       | Default               | Description                  |
 * |-------------|------------|-----------------------|------------------------------|
 * | title       | string     | 'Something went wrong'| Error heading                |
 * | description | string     | -                     | Human-readable error detail  |
 * | onRetry     | () => void | undefined             | Retry callback               |
 * | retryLabel  | string     | 'Retry'               | Retry button text            |
 */
import { cn } from '../../lib/cn';
import { Button } from './Button';
import { Icon } from './Icon';

export interface ErrorStateProps {
  title?: string;
  description: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  title = 'Something went wrong',
  description,
  onRetry,
  retryLabel = 'Retry',
  className,
}: ErrorStateProps) {
  return (
    <article
      role="alert"
      className={cn(
        'bg-surface border border-outline-variant rounded p-gutter-2xl flex flex-col items-center text-center justify-center gap-gutter-md',
        className,
      )}
    >
      <div className="w-11 h-11 rounded-full bg-status-error-bg text-status-error-text flex items-center justify-center">
        <Icon name="error_outline" className="text-headline-lg" />
      </div>
      <div className="flex flex-col gap-gutter-xs max-w-sm">
        <h3 className="font-headline text-headline-md text-surface-on-surface">{title}</h3>
        <p className="font-body text-body-sm text-surface-variant text-pretty">{description}</p>
      </div>
      {onRetry && (
        <Button
          variant="secondary"
          onClick={onRetry}
          leftIcon={<Icon name="refresh" className="text-headline-sm" />}
        >
          {retryLabel}
        </Button>
      )}
    </article>
  );
}
