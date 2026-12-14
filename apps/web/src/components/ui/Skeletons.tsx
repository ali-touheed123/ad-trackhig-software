/**
 * Props:
 * | Component     | Prop    | Type   | Default | Description                    |
 * |---------------|---------|--------|---------|--------------------------------|
 * | KpiSkeleton   | count   | number | 3       | Number of skeleton KPI cards   |
 * | TableSkeleton | rows    | number | 5       | Number of 36px table rows      |
 * | TableSkeleton | columns | number | 5       | Number of skeleton columns     |
 */
import { cn } from '../../lib/cn';

export interface KpiSkeletonProps {
  count?: number;
  className?: string;
}

export function KpiSkeleton({ count = 3, className }: KpiSkeletonProps) {
  return (
    <div
      className={cn('grid grid-cols-1 md:grid-cols-3 gap-gutter-xl', className)}
      aria-busy="true"
      aria-label="Loading metrics"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="bg-surface border border-outline-variant rounded p-gutter-xl flex flex-col gap-gutter-md"
        >
          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="h-3.5 w-24 rounded-sm bg-surface-high animate-pulse" />
            <div className="h-4 w-12 rounded-full bg-surface-container animate-pulse" />
          </div>
          <div className="h-7 w-32 rounded-sm bg-surface-high animate-pulse" />
          <div className="h-3 w-28 rounded-sm bg-surface-container animate-pulse" />
        </div>
      ))}
    </div>
  );
}

export interface TableSkeletonProps {
  rows?: number;
  columns?: number;
  className?: string;
}

export function TableSkeleton({ rows = 5, columns = 5, className }: TableSkeletonProps) {
  return (
    <div
      className={cn(
        'bg-surface border border-outline-variant rounded overflow-hidden',
        className,
      )}
      aria-busy="true"
      aria-label="Loading table"
    >
      <div
        className="px-gutter-lg py-gutter-md bg-surface-low border-b border-outline-variant grid gap-gutter-lg"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: columns }).map((_, idx) => (
          <div
            key={idx}
            className={cn(
              'h-3 w-16 rounded-sm bg-surface-high',
              idx >= columns - 2 && 'justify-self-end',
            )}
          />
        ))}
      </div>
      <div className="divide-y divide-outline-variant">
        {Array.from({ length: rows }).map((_, rowIdx) => (
          <div
            key={rowIdx}
            className="h-9 px-gutter-lg grid items-center gap-gutter-lg"
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: columns }).map((_, colIdx) => (
              <div
                key={colIdx}
                className={cn(
                  'h-3 rounded-sm bg-surface-container animate-pulse',
                  colIdx === 0 ? 'w-32' : 'w-16',
                  colIdx >= columns - 2 && 'justify-self-end',
                )}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
