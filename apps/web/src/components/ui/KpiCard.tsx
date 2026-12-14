/**
 * Props:
 * | Prop       | Type                                       | Default | Description                        |
 * |------------|--------------------------------------------|---------|------------------------------------|
 * | label      | string                                     | -       | Metric title                       |
 * | value      | string                                     | -       | Formatted primary KPI value        |
 * | comparison | string                                     | -       | Previous-period comparison text    |
 * | delta      | string                                     | -       | Delta pill text (e.g. "+12.4%")    |
 * | deltaTone  | 'positive' \| 'negative' \| 'neutral'      | 'positive' | Delta badge color               |
 * | variant    | 'plain' \| 'hero'                          | 'plain' | Plain white card or indigo gradient|
 * | accent     | 'blue' \| 'teal' \| 'violet' \| 'amber' \| 'primary' | 'primary' | Icon chip accent (plain) |
 * | icon       | string                                     | -       | Material Symbols icon name         |
 */
import { cn } from '../../lib/cn';
import { Icon } from './Icon';

export type KpiAccent = 'blue' | 'teal' | 'violet' | 'amber' | 'primary';

export interface KpiCardProps {
  label: string;
  value: string;
  comparison?: string;
  delta?: string;
  deltaTone?: 'positive' | 'negative' | 'neutral';
  variant?: 'plain' | 'hero';
  accent?: KpiAccent;
  icon?: string;
  className?: string;
}

const accentChipMap: Record<KpiAccent, string> = {
  blue: 'bg-blue-container text-blue',
  teal: 'bg-teal-container text-teal',
  violet: 'bg-violet-container text-violet',
  amber: 'bg-amber-container text-amber',
  primary: 'bg-primary-container text-primary',
};

const deltaToneMap = {
  positive: 'bg-status-active-bg text-status-active-text',
  negative: 'bg-status-error-bg text-status-error-text',
  neutral: 'bg-status-paused-bg text-status-paused-text',
};

export function KpiCard({
  label,
  value,
  comparison,
  delta,
  deltaTone = 'positive',
  variant = 'plain',
  accent = 'primary',
  icon,
  className,
}: KpiCardProps) {
  const isHero = variant === 'hero';

  return (
    <article
      className={cn(
        'h-full min-w-0 rounded p-gutter-md flex flex-col justify-between gap-gutter-sm transition-all duration-state ease-out hover:-translate-y-0.5',
        isHero
          ? 'bg-gradient-to-br from-primary to-violet text-white shadow-card'
          : 'bg-surface border border-outline-variant shadow-card',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-gutter-xs min-w-0">
        {icon ? (
          <span
            className={cn(
              'w-7 h-7 rounded-full inline-flex items-center justify-center shrink-0',
              isHero ? 'bg-white/15 text-white' : accentChipMap[accent],
            )}
          >
            <Icon name={icon} className="text-body-md" />
          </span>
        ) : (
          <span />
        )}
        {delta && (
          <span
            className={cn(
              'shrink-0 inline-flex items-center px-1.5 py-0.5 rounded-full font-label text-label-sm tabular-nums',
              isHero ? 'bg-white/15 text-white' : deltaToneMap[deltaTone],
            )}
          >
            {delta}
          </span>
        )}
      </div>
      <div className="min-w-0">
        <span
          className={cn(
            'block font-label text-label-md mb-0.5 truncate',
            isHero ? 'text-white/80' : 'text-surface-variant',
          )}
        >
          {label}
        </span>
        <p
          className={cn(
            'font-kpi text-kpi-value font-bold tabular-nums truncate',
            isHero ? 'text-white' : 'text-surface-on-surface',
          )}
        >
          {value}
        </p>
        {comparison && (
          <p
            className={cn(
              'font-body text-body-sm tabular-nums truncate',
              isHero ? 'text-white/75' : 'text-surface-variant',
            )}
          >
            {comparison}
          </p>
        )}
      </div>
    </article>
  );
}
