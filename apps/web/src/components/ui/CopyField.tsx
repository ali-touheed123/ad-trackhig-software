/**
 * Props:
 * | Prop      | Type   | Default | Description                      |
 * |-----------|--------|---------|----------------------------------|
 * | value     | string | -       | Monospace string to display/copy |
 * | label     | string | -       | Optional field label             |
 * | className | string | ''      | Additional CSS classes           |
 */
import { useState } from 'react';
import { cn } from '../../lib/cn';
import { Icon } from './Icon';

export interface CopyFieldProps {
  value: string;
  label?: string;
  className?: string;
}

export function CopyField({ value, label, className }: CopyFieldProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className={cn('flex flex-col gap-gutter-xs', className)}>
      {label && <span className="font-label text-label-md text-surface-on-surface">{label}</span>}
      <div className="flex items-center justify-between gap-gutter-sm px-gutter-md py-1.5 rounded-md bg-surface-low border border-outline-variant">
        <code className="font-mono text-mono-sm text-surface-on-surface truncate">{value}</code>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? 'Copied' : 'Copy to clipboard'}
          className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-surface border border-outline-variant font-label text-label-sm text-surface-variant hover:text-surface-on-surface hover:bg-surface-container transition-colors duration-state"
        >
          <Icon name={copied ? 'check' : 'content_copy'} className="text-body-sm" />
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
    </div>
  );
}
