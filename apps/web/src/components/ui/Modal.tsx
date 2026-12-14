/**
 * Props:
 * | Component     | Prop         | Type                         | Default | Description                  |
 * |---------------|--------------|------------------------------|---------|------------------------------|
 * | Modal         | open         | boolean                      | -       | Controls visibility          |
 * | Modal         | onClose      | () => void                   | -       | Close callback               |
 * | Modal         | title        | string                       | -       | Dialog heading               |
 * | Modal         | footer       | ReactNode                    | -       | Optional footer actions      |
 * | ConfirmDialog | onConfirm    | () => void                   | -       | Confirmation action          |
 * | ConfirmDialog | tone         | 'primary' \| 'danger'        | 'primary' | Confirm button style       |
 */
import { useEffect, type ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Button } from './Button';
import { Icon } from './Icon';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  footer,
  children,
  className,
}: ModalProps) {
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
      className="fixed inset-0 z-50 flex items-center justify-center p-gutter-lg bg-black/50 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className={cn(
          'w-full max-w-md bg-surface border border-outline-variant rounded-lg shadow-popover overflow-hidden',
          className,
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="px-gutter-xl py-gutter-lg border-b border-outline-variant flex items-start justify-between gap-gutter-md">
          <div>
            <h2 className="font-headline text-headline-md text-surface-on-surface">{title}</h2>
            {description && (
              <p className="font-body text-body-sm text-surface-variant mt-0.5">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            title="Close dialog"
            className="text-surface-variant hover:text-surface-on-surface p-1 rounded-md hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Icon name="close" className="text-headline-md" />
          </button>
        </header>
        <div className="p-gutter-xl">{children}</div>
        {footer && (
          <footer className="px-gutter-xl py-gutter-md bg-surface-low border-t border-outline-variant flex items-center justify-end gap-gutter-sm">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="font-body text-body-sm text-surface-variant">{description}</p>
    </Modal>
  );
}
