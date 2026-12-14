/**
 * Props:
 * | Prop        | Type                                    | Default       | Description                      |
 * |-------------|-----------------------------------------|---------------|----------------------------------|
 * | label       | string                                  | undefined     | Field label                      |
 * | placeholder | string                                  | 'Select…'     | Trigger placeholder              |
 * | value       | string[]                                | -             | Selected option IDs              |
 * | onChange    | (ids: string[]) => void                 | -             | Selection change handler         |
 * | loadOptions | (query: string) => Promise<SelectOption[]> | -          | Async search loader              |
 */
import { useEffect, useState } from 'react';
import { cn } from '../../lib/cn';
import { Icon } from './Icon';

export interface SelectOption {
  id: string;
  label: string;
  meta?: string;
}

export interface MultiSelectProps {
  label?: string;
  placeholder?: string;
  value: string[];
  onChange: (ids: string[]) => void;
  loadOptions: (query: string) => Promise<SelectOption[]>;
  className?: string;
}

export function MultiSelect({
  label,
  placeholder = 'Search and select…',
  value,
  onChange,
  loadOptions,
  className,
}: MultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<SelectOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      loadOptions(query)
        .then((res) => {
          if (active) setOptions(res);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query, loadOptions]);

  const toggleId = (id: string) => {
    if (value.includes(id)) {
      onChange(value.filter((item) => item !== id));
    } else {
      onChange([...value, id]);
    }
  };

  return (
    <div className={cn('relative flex flex-col gap-gutter-xs', className)}>
      {label && <span className="font-label text-label-md text-surface-on-surface">{label}</span>}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="h-9 px-gutter-md rounded-md bg-surface border border-outline-variant flex items-center justify-between gap-gutter-sm text-start hover:bg-surface-low"
      >
        <span className="font-body text-body-sm text-surface-on-surface truncate">
          {value.length > 0 ? `${value.length} selected` : placeholder}
        </span>
        <Icon name="expand_more" className="text-headline-md text-surface-variant" />
      </button>

      {open && (
        <div className="absolute top-full mt-1 start-0 w-full min-w-[240px] bg-surface border border-outline-variant rounded-md shadow-popover z-30 p-gutter-sm flex flex-col gap-gutter-xs">
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-sm bg-surface-low border border-outline-variant">
            <Icon name="search" className="text-body-md text-surface-variant" />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type to search…"
              className="w-full bg-transparent border-0 p-0 font-body text-body-sm text-surface-on-surface focus:outline-none"
            />
          </div>

          <div className="max-h-48 overflow-y-auto divide-y divide-outline-variant/40">
            {loading ? (
              <div className="py-3 text-center font-body text-body-sm text-surface-variant">
                Loading…
              </div>
            ) : options.length === 0 ? (
              <div className="py-3 text-center font-body text-body-sm text-surface-variant">
                No matches
              </div>
            ) : (
              options.map((opt) => {
                const checked = value.includes(opt.id);
                return (
                  <label
                    key={opt.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 cursor-pointer hover:bg-surface-container rounded-sm"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleId(opt.id)}
                        className="rounded-sm border-outline-variant text-primary focus:ring-primary"
                      />
                      <span className="font-body text-body-sm text-surface-on-surface truncate">
                        {opt.label}
                      </span>
                    </span>
                    {opt.meta && (
                      <span className="font-mono text-mono-xs text-surface-variant shrink-0">
                        {opt.meta}
                      </span>
                    )}
                  </label>
                );
              })
            )}
          </div>

          {value.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-start px-2 py-1 font-label text-label-sm text-primary hover:underline"
            >
              Clear selection ({value.length})
            </button>
          )}
        </div>
      )}
    </div>
  );
}
