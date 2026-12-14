/**
 * Props:
 * | Prop    | Type                | Default | Description                    |
 * |---------|---------------------|---------|--------------------------------|
 * | open    | boolean             | -       | Controls palette visibility    |
 * | onClose | () => void          | -       | Close callback                 |
 * | items   | CommandItem[]       | -       | Searchable navigation commands |
 */
import { useEffect, useMemo, useState } from 'react';
import { Icon } from './Icon';

export interface CommandItem {
  id: string;
  label: string;
  group: string;
  icon?: string;
  shortcut?: string;
  onSelect: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  items: CommandItem[];
}

export function CommandPalette({ open, onClose, items }: CommandPaletteProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q),
    );
  }, [items, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-gutter-lg bg-black/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-surface border border-outline-variant rounded-lg shadow-popover overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-gutter-sm px-gutter-lg py-gutter-md border-b border-outline-variant">
          <Icon name="search" className="text-headline-md text-surface-variant" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to page or action…"
            className="w-full bg-transparent border-0 p-0 font-body text-body-md text-surface-on-surface placeholder:text-surface-variant focus:outline-none focus:ring-0"
          />
          <kbd className="px-1.5 py-0.5 rounded-sm bg-surface-low border border-outline-variant font-mono text-mono-xs text-surface-variant">
            ESC
          </kbd>
        </div>

        <ul className="max-h-80 overflow-y-auto p-gutter-sm divide-y divide-outline-variant/40">
          {filtered.length === 0 ? (
            <li className="px-gutter-md py-gutter-xl text-center font-body text-body-sm text-surface-variant">
              No matching commands
            </li>
          ) : (
            filtered.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    item.onSelect();
                    onClose();
                  }}
                  className="w-full flex items-center justify-between gap-gutter-md px-gutter-md py-gutter-sm rounded-md text-start hover:bg-surface-container transition-colors duration-state"
                >
                  <span className="flex items-center gap-gutter-sm min-w-0">
                    <Icon
                      name={item.icon ?? 'arrow_forward'}
                      className="text-headline-sm text-surface-variant"
                    />
                    <span className="font-label text-label-md text-surface-on-surface truncate">
                      {item.label}
                    </span>
                  </span>
                  <span className="font-mono text-mono-xs text-surface-variant shrink-0">
                    {item.shortcut ?? item.group}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
