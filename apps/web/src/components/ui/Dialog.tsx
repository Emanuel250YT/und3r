import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '@/components/ui/primitives';
import { useI18n } from '@/i18n';

/**
 * A cartoon sheet over the page: centred on wide screens, a bottom sheet on
 * phones. Escape and the backdrop close it.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}) {
  const { m } = useI18n();
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [open, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
          <motion.button
            type="button"
            aria-label={m.common.close}
            className="absolute inset-0 cursor-default bg-ink/45"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className={cx(
              'relative flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[28px] border-[3px] border-ink bg-white shadow-[0_-6px_0_0_var(--color-iris)] sm:max-w-lg sm:rounded-[28px] sm:shadow-[6px_6px_0_0_var(--color-ink)]',
              className,
            )}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          >
            <header className="flex items-center justify-between gap-3 border-b-[2.5px] border-ink px-6 py-4">
              <h2 id={titleId} className="text-[22px] font-semibold">
                {title}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label={m.common.close}
                className="grid size-10 place-items-center rounded-full border-[2.5px] border-ink bg-white shadow-[2px_2px_0_0_var(--color-ink)] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
              >
                <X className="size-5" strokeWidth={2.6} />
              </button>
            </header>
            <div className="overflow-y-auto px-6 py-5">{children}</div>
            {footer && (
              <footer className="flex flex-wrap justify-end gap-3 border-t-[2.5px] border-ink bg-mist px-6 py-4 pb-[max(16px,env(safe-area-inset-bottom))]">
                {footer}
              </footer>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
