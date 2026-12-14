/**
 * Props:
 * | Prop       | Type                                 | Default | Description                  |
 * |------------|--------------------------------------|---------|------------------------------|
 * | from       | string                               | -       | ISO date YYYY-MM-DD          |
 * | to         | string                               | -       | ISO date YYYY-MM-DD          |
 * | tz         | string                               | -       | IANA timezone string         |
 * | preset     | 'today'\|'7d'\|'30d'\|'mtd'\|'custom'| -       | Active preset                |
 * | onPreset   | (preset) => void                     | -       | Preset selection handler     |
 * | onCustom   | (from: string, to: string) => void   | -       | Custom range apply handler   |
 * | onTimezone | (tz: string) => void                 | -       | Timezone change handler      |
 */
import { useState } from 'react';
import { cn } from '../../lib/cn';
import type { RangePreset } from '../../stores/useRange';
import { Button } from './Button';
import { Icon } from './Icon';

export interface DateRangePickerProps {
  from: string;
  to: string;
  tz: string;
  preset: RangePreset;
  onPreset: (preset: Exclude<RangePreset, 'custom'>) => void;
  onCustom: (from: string, to: string) => void;
  onTimezone: (tz: string) => void;
  className?: string;
}

const PRESETS: Array<{ id: Exclude<RangePreset, 'custom'>; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'mtd', label: 'Month to date' },
];

const TIMEZONES = [
  { id: 'America/New_York', label: 'EST (UTC-5)' },
  { id: 'America/Chicago', label: 'CST (UTC-6)' },
  { id: 'America/Los_Angeles', label: 'PST (UTC-8)' },
  { id: 'UTC', label: 'UTC' },
  { id: 'Asia/Karachi', label: 'PKT (UTC+5)' },
];

export function DateRangePicker({
  from,
  to,
  tz,
  preset,
  onPreset,
  onCustom,
  onTimezone,
  className,
}: DateRangePickerProps) {
  const [open, setOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);

  const tzShort = TIMEZONES.find((t) => t.id === tz)?.label ?? tz;
  const rangeLabel = from === to ? from : `${from} – ${to}`;

  return (
    <div className={cn('relative', className)}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setDraftFrom(from);
          setDraftTo(to);
          setOpen((v) => !v);
        }}
        className="inline-flex items-center gap-gutter-sm px-gutter-md py-1.5 rounded-md bg-surface border border-outline-variant text-surface-on-surface hover:bg-surface-low transition-colors duration-state focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <Icon name="calendar_today" className="text-headline-md text-surface-variant" />
        <span className="font-label text-label-md tabular-nums">{rangeLabel}</span>
        <span className="text-outline-variant" aria-hidden="true">
          |
        </span>
        <span className="font-mono text-mono-xs text-surface-variant">{tzShort}</span>
        <Icon name="expand_more" className="text-headline-md text-surface-variant" />
      </button>

      {open && (
        <div className="absolute end-0 mt-gutter-xs w-72 rounded-md bg-surface border border-outline-variant shadow-popover p-gutter-md z-30 flex flex-col gap-gutter-md">
          <div className="flex flex-col gap-1">
            {PRESETS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onPreset(item.id);
                  setOpen(false);
                }}
                className={cn(
                  'w-full text-start px-gutter-md py-1.5 rounded-sm font-body text-body-sm transition-colors',
                  preset === item.id
                    ? 'bg-primary-container text-primary-on-container font-medium'
                    : 'text-surface-on-surface hover:bg-surface-container',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="border-t border-outline-variant pt-gutter-sm flex flex-col gap-gutter-xs">
            <span className="font-label text-label-sm text-surface-variant">Custom range</span>
            <div className="grid grid-cols-2 gap-gutter-xs">
              <input
                type="date"
                value={draftFrom}
                onChange={(e) => setDraftFrom(e.target.value)}
                className="rounded-sm bg-surface-low border border-outline-variant px-2 py-1 font-mono text-mono-xs text-surface-on-surface"
              />
              <input
                type="date"
                value={draftTo}
                onChange={(e) => setDraftTo(e.target.value)}
                className="rounded-sm bg-surface-low border border-outline-variant px-2 py-1 font-mono text-mono-xs text-surface-on-surface"
              />
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                if (draftFrom && draftTo) {
                  onCustom(draftFrom, draftTo);
                  setOpen(false);
                }
              }}
            >
              Apply custom range
            </Button>
          </div>

          <div className="border-t border-outline-variant pt-gutter-sm flex flex-col gap-gutter-xs">
            <label className="font-label text-label-sm text-surface-variant" htmlFor="tz-select">
              Timezone
            </label>
            <select
              id="tz-select"
              value={tz}
              onChange={(e) => onTimezone(e.target.value)}
              className="rounded-sm bg-surface-low border border-outline-variant px-2 py-1 font-body text-body-sm text-surface-on-surface"
            >
              {TIMEZONES.map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zone.label} — {zone.id}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </div>
  );
}
