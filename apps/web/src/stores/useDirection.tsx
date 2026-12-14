import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Locale } from '../lib/i18n';

export type Direction = 'ltr' | 'rtl';

interface DirectionContextValue {
  dir: Direction;
  locale: Locale;
  setDirection: (dir: Direction) => void;
  toggleDirection: () => void;
}

const DirectionContext = createContext<DirectionContextValue | null>(null);
const STORAGE_KEY = 'ba-dir';

export function DirectionProvider({ children }: { children: ReactNode }) {
  const [dir, setDirState] = useState<Direction>(() => {
    if (typeof window === 'undefined') return 'ltr';
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'rtl' || saved === 'ltr') return saved;
    } catch {
      // ignore storage errors
    }
    return 'ltr';
  });

  const locale: Locale = dir === 'rtl' ? 'ur' : 'en';

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('dir', dir);
    root.setAttribute('lang', locale);
    try {
      window.localStorage.setItem(STORAGE_KEY, dir);
    } catch {
      // ignore storage errors
    }
  }, [dir, locale]);

  const setDirection = (next: Direction) => setDirState(next);
  const toggleDirection = () => setDirState((prev) => (prev === 'ltr' ? 'rtl' : 'ltr'));

  return (
    <DirectionContext.Provider value={{ dir, locale, setDirection, toggleDirection }}>
      {children}
    </DirectionContext.Provider>
  );
}

export function useDirection(): DirectionContextValue {
  const ctx = useContext(DirectionContext);
  if (!ctx) {
    throw new Error('useDirection must be used inside DirectionProvider');
  }
  return ctx;
}
