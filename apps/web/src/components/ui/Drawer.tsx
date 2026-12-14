/**
 * Props:
 * | Prop     | Type       | Default | Description                  |
 * |----------|------------|---------|------------------------------|
 * | open     | boolean    | -       | Controls drawer visibility   |
 * | onClose  | () => void | -       | Close callback               |
 * | title    | string     | -       | Drawer header title          |
 * | subtitle | string     | -       | Optional header subtitle     |
 * | footer   | ReactNode  | -       | Optional sticky footer       |
 */
import { useEffect, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Icon } from './Icon';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  footer,
  children,
  className,
}: DrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <aside
        className={cn(
          'w-full max-w-lg h-full bg-surface border-s border-outline-variant shadow-popover flex flex-col',
          className,
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-gutter-xl py-gutter-lg border-b border-outline-variant flex items-start justify-between gap-gutter-md shrink-0">
          <div className="min-w-0">
            <h2 className="font-headline text-headline-md text-surface-on-surface truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="font-body text-body-sm text-surface-variant mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            title="Close drawer"
            className="text-surface-variant hover:text-surface-on-surface p-1 rounded-md hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Icon name="close" className="text-headline-md" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto p-gutter-xl">{children}</div>
        {footer && (
          <footer className="px-gutter-xl py-gutter-md bg-surface-low border-t border-outline-variant flex items-center justify-end gap-gutter-sm shrink-0">
            {footer}
          </footer>
        )}
      </aside>
    </div>
  );
}
