import { CircleAlert, CircleCheck } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

type Tone = 'ok' | 'error';
interface Toast {
  id: number;
  tone: Tone;
  text: string;
}

interface Toaster {
  ok: (text: string) => void;
  error: (text: string) => void;
}

const ToastContext = createContext<Toaster | null>(null);
let nextId = 1;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((tone: Tone, text: string) => {
    const id = nextId++;
    setToasts((list) => [...list.slice(-2), { id, tone, text }]);
    setTimeout(
      () => setToasts((list) => list.filter((t) => t.id !== id)),
      tone === 'error' ? 6000 : 3500,
    );
  }, []);
  const value = useMemo<Toaster>(
    () => ({ ok: (text) => push('ok', text), error: (text) => push('error', text) }),
    [push],
  );
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-3 z-50 flex flex-col items-center gap-2 px-4"
      >
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: -12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8 }}
              role={t.tone === 'error' ? 'alert' : 'status'}
              className="pointer-events-auto flex max-w-md items-start gap-2.5 rounded-2xl border-[2.5px] border-ink bg-ink px-4 py-3 text-[14.5px] font-semibold text-white shadow-[4px_4px_0_0_var(--color-iris)]"
            >
              {t.tone === 'ok' ? (
                <CircleCheck className="mt-0.5 size-4.5 shrink-0 text-mint" />
              ) : (
                <CircleAlert className="mt-0.5 size-4.5 shrink-0 text-[#ff8fa8]" />
              )}
              <span>{t.text}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): Toaster {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast outside ToastProvider');
  return ctx;
}
