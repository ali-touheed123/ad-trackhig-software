/**
 * Props:
 * | Prop     | Type                      | Default | Description                  |
 * |----------|---------------------------|---------|------------------------------|
 * | items    | TabItem[]                 | -       | Tab definitions              |
 * | value    | string                    | -       | Active tab id                |
 * | onChange | (id: string) => void      | -       | Tab switch callback          |
 */
import { cn } from '../../lib/cn';

export interface TabItem {
  id: string;
  label: string;
  count?: number;
}

export interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}

export function Tabs({ items, value, onChange, className }: TabsProps) {
  return (
    <div
      role="tablist"
      className={cn(
        'inline-flex flex-wrap items-center gap-1 p-1 rounded-md bg-surface-low border border-outline-variant',
        className,
      )}
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={cn(
              'inline-flex items-center gap-1.5 px-3 py-1 rounded-sm font-label text-label-md transition-colors duration-state',
              active
                ? 'bg-surface text-surface-on-surface shadow-card'
                : 'text-surface-variant hover:text-surface-on-surface',
            )}
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span
                className={cn(
                  'px-1.5 py-0.2 rounded-full text-label-sm tabular-nums',
                  active
                    ? 'bg-primary-container text-primary-on-container'
                    : 'bg-surface-container text-surface-variant',
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
