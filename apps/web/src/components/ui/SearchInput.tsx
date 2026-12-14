/**
 * Props:
 * | Prop        | Type                   | Default     | Description                    |
 * |-------------|------------------------|-------------|--------------------------------|
 * | value       | string                 | -           | Controlled search value        |
 * | onChange    | (val: string) => void  | -           | Change handler                 |
 * | placeholder | string                 | 'Search…'   | Input placeholder              |
 * | shortcut    | string                 | undefined   | Optional kbd hint (e.g. Ctrl K)|
 */
import type { InputHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';
import { Icon } from './Icon';

export interface SearchInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string;
  onChange: (value: string) => void;
  shortcut?: string;
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search…',
  shortcut,
  className,
  ...rest
}: SearchInputProps) {
  return (
    <div
      className={cn(
        'flex items-center gap-gutter-sm px-gutter-md py-1.5 rounded-md bg-surface-low border border-outline-variant focus-within:border-primary focus-within:ring-1 focus-within:ring-primary transition-colors duration-state',
        className,
      )}
    >
      <Icon name="search" className="text-headline-md text-surface-variant" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full bg-transparent border-0 p-0 font-body text-body-sm text-surface-on-surface placeholder:text-surface-variant focus:outline-none focus:ring-0"
        {...rest}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="text-surface-variant hover:text-surface-on-surface"
        >
          <Icon name="close" className="text-body-md" />
        </button>
      )}
      {shortcut && !value && (
        <kbd className="shrink-0 px-1.5 py-0.5 rounded-sm bg-surface border border-outline-variant font-mono text-mono-xs text-surface-variant">
          {shortcut}
        </kbd>
      )}
    </div>
  );
}
