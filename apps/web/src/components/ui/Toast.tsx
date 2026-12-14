/**
 * Props:
 * | Export        | Parameter | Type                                       | Description               |
 * |---------------|-----------|--------------------------------------------|---------------------------|
 * | ToastProvider | children  | ReactNode                                  | Wraps app with toast stack|
 * | useToast      | showToast | (opts: ToastOptions) => void               | Push toast with optional undo |
 */
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Icon } from './Icon';

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastOptions {
  message: string;
  tone?: ToastTone;
  onUndo?: () => void;
  durationMs?: number;
}

interface ToastItem extends ToastOptions {
  id: string;
}

interface ToastContextValue {
  showToast: (options: ToastOptions) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const toneIcon: Record<ToastTone, string> = {
  info: 'info',
  success: 'check_circle',
  error: 'error',
};

const toneIconClass: Record<ToastTone, string> = {
  info: 'text-primary',
  success: 'text-status-active-text',
  error: 'text-status-error-text',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (options: ToastOptions) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const duration = options.durationMs ?? 5000;
      setToasts((prev) => [...prev, { ...options, id }]);
      if (duration > 0) {
        window.setTimeout(() => dismissToast(id), duration);
      }
    },
    [dismissToast],
  );

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 end-4 z-50 flex flex-col gap-gutter-sm max-w-sm w-full pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((toast) => {
          const tone = toast.tone ?? 'info';
          return (
            <div
              key={toast.id}
              role="status"
              className={cn(
                'pointer-events-auto flex items-center justify-between gap-gutter-md px-gutter-lg py-gutter-md rounded-md bg-surface border border-outline-variant shadow-popover',
              )}
            >
              <div className="flex items-center gap-gutter-sm min-w-0">
                <Icon name={toneIcon[tone]} className={cn('text-headline-md', toneIconClass[tone])} />
                <span className="font-body text-body-sm text-surface-on-surface truncate">
                  {toast.message}
                </span>
              </div>
              <div className="flex items-center gap-gutter-xs shrink-0">
                {toast.onUndo && (
                  <button
                    type="button"
                    onClick={() => {
                      toast.onUndo?.();
                      dismissToast(toast.id);
                    }}
                    className="px-2 py-0.5 rounded-sm font-label text-label-sm text-primary hover:bg-primary-container"
                  >
                    Undo
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  title="Dismiss notification"
                  className="text-surface-variant hover:text-surface-on-surface p-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <Icon name="close" className="text-body-md" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside ToastProvider');
  }
  return ctx;
}
