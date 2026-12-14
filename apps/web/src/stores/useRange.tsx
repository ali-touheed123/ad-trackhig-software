import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';

export type RangePreset = 'today' | '7d' | '30d' | 'mtd' | 'custom';

export interface DateRangeState {
  from: string;
  to: string;
  tz: string;
  preset: RangePreset;
}

interface RangeContextValue extends DateRangeState {
  setPreset: (preset: Exclude<RangePreset, 'custom'>) => void;
  setCustomRange: (from: string, to: string) => void;
  setTimezone: (tz: string) => void;
  resetRange: () => void;
}

const RangeContext = createContext<RangeContextValue | null>(null);

const DEFAULT_TZ = 'America/New_York';

function formatIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function computePresetDates(preset: Exclude<RangePreset, 'custom'>): { from: string; to: string } {
  const now = new Date();
  const to = formatIsoDate(now);
  const start = new Date(now);
  if (preset === 'today') {
    return { from: to, to };
  }
  if (preset === '7d') {
    start.setUTCDate(start.getUTCDate() - 6);
    return { from: formatIsoDate(start), to };
  }
  if (preset === '30d') {
    start.setUTCDate(start.getUTCDate() - 29);
    return { from: formatIsoDate(start), to };
  }
  // mtd
  start.setUTCDate(1);
  return { from: formatIsoDate(start), to };
}

function isPreset(val: string | null): val is RangePreset {
  return val === 'today' || val === '7d' || val === '30d' || val === 'mtd' || val === 'custom';
}

export function RangeProvider({ children }: { children: ReactNode }) {
  const [searchParams, setSearchParams] = useSearchParams();

  const state = useMemo<DateRangeState>(() => {
    const rawPreset = searchParams.get('preset');
    const preset: RangePreset = isPreset(rawPreset) ? rawPreset : '7d';
    const defaults = computePresetDates(preset === 'custom' ? '7d' : preset);
    const from = searchParams.get('from') || defaults.from;
    const to = searchParams.get('to') || defaults.to;
    const tz = searchParams.get('tz') || DEFAULT_TZ;
    return { from, to, tz, preset };
  }, [searchParams]);

  const updateParams = useCallback(
    (next: Partial<DateRangeState>) => {
      setSearchParams(
        (prev) => {
          const merged = new URLSearchParams(prev);
          if (next.preset !== undefined) merged.set('preset', next.preset);
          if (next.from !== undefined) merged.set('from', next.from);
          if (next.to !== undefined) merged.set('to', next.to);
          if (next.tz !== undefined) merged.set('tz', next.tz);
          return merged;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const setPreset = useCallback(
    (preset: Exclude<RangePreset, 'custom'>) => {
      const { from, to } = computePresetDates(preset);
      updateParams({ preset, from, to });
    },
    [updateParams],
  );

  const setCustomRange = useCallback(
    (from: string, to: string) => {
      updateParams({ preset: 'custom', from, to });
    },
    [updateParams],
  );

  const setTimezone = useCallback(
    (tz: string) => {
      updateParams({ tz });
    },
    [updateParams],
  );

  const resetRange = useCallback(() => {
    setPreset('7d');
  }, [setPreset]);

  return (
    <RangeContext.Provider
      value={{ ...state, setPreset, setCustomRange, setTimezone, resetRange }}
    >
      {children}
    </RangeContext.Provider>
  );
}

export function useRange(): RangeContextValue {
  const ctx = useContext(RangeContext);
  if (!ctx) {
    throw new Error('useRange must be used inside RangeProvider');
  }
  return ctx;
}
