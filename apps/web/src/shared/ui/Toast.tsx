import { AnimatePresence, motion } from 'motion/react';
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Glass } from './Glass';
import { WarningIcon } from './icons';
import { fades, springs } from './motion';

export interface ToastOptions {
  message: string;
  tone?: 'neutral' | 'danger';
  action?: { label: string; run: () => void };
}

interface Entry extends ToastOptions {
  id: number;
}

const ToastContext = createContext<(options: ToastOptions) => void>(() => undefined);

export const useToast = () => useContext(ToastContext);

const duration = (options: ToastOptions) => (options.action ? 8000 : options.tone === 'danger' ? 6000 : 4500);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const nextId = useRef(1);
  const lastShown = useRef(new Map<string, number>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const dismiss = useCallback((id: number) => setEntries((list) => list.filter((entry) => entry.id !== id)), []);
  const show = useCallback(
    (options: ToastOptions) => {
      const now = Date.now();
      if (!options.action && now - (lastShown.current.get(options.message) ?? -Infinity) < 4000) return;
      lastShown.current.set(options.message, now);
      const id = nextId.current++;
      setEntries((list) => [...list.slice(-1), { ...options, id }]);
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        dismiss(id);
      }, duration(options));
      timers.current.add(timer);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts">
        <AnimatePresence mode="popLayout" initial={false}>
          {entries.map((entry) => (
            <motion.div
              key={entry.id}
              className="toast-slot"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0, transition: springs.soft }}
              exit={{ opacity: 0, y: 12, transition: fades.quick }}
            >
              <Glass strong className="toast" role={entry.tone === 'danger' ? 'alert' : 'status'}>
                {entry.tone === 'danger' && <WarningIcon className="toast-icon" />}
                <span>{entry.message}</span>
                {entry.action && (
                  <button
                    type="button"
                    className="btn btn-small btn-ghost"
                    onClick={() => {
                      dismiss(entry.id);
                      entry.action!.run();
                    }}
                  >
                    {entry.action.label}
                  </button>
                )}
              </Glass>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
