import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';
import clsx from 'clsx';

export type ToastKind = 'success' | 'error' | 'warning' | 'info';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
  action?: ToastAction;
}

interface ToastContextType {
  push: (message: string, kind?: ToastKind, action?: ToastAction) => void;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

// eslint-disable-next-line react-refresh/only-export-components
export function useToast() {
  const ctx = useContext(ToastContext);
  if (ctx === undefined) throw new Error('useToast must be used within a ToastProvider');
  return ctx;
}

const KIND_STYLES: Record<ToastKind, { bg: string; icon: typeof CheckCircle2 }> = {
  success: { bg: 'bg-archive-green/95 text-background', icon: CheckCircle2 },
  error: { bg: 'bg-badge-danger-fg/95 text-background', icon: XCircle },
  warning: { bg: 'bg-turmeric/95 text-near-black', icon: AlertTriangle },
  info: { bg: 'bg-iron-gall/95 text-background', icon: Info },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const counter = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((cur) => cur.filter((t) => t.id !== id));
  }, []);

  const push = useCallback((message: string, kind: ToastKind = 'info', action?: ToastAction) => {
    const id = ++counter.current;
    setToasts((cur) => [...cur, { id, message, kind, action }]);
  }, []);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timers = toasts.map((t) => window.setTimeout(() => dismiss(t.id), t.action ? 6000 : 4000));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [toasts, dismiss]);

  const value = useMemo(() => ({ push, dismiss }), [push, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        data-toast-region="true"
        className="fixed top-4 right-4 max-md:left-4 z-[1000] flex flex-col gap-2 max-w-sm max-md:ml-auto"
      >
        {toasts.map((t) => {
          const { bg, icon: Icon } = KIND_STYLES[t.kind];
          return (
            <div
              key={t.id}
              role={t.kind === 'error' ? 'alert' : 'status'}
              aria-live={t.kind === 'error' ? 'assertive' : 'polite'}
              className={clsx(
                'flex items-start gap-2 px-3 py-2 rounded-md shadow-lg text-sm',
                bg
              )}
            >
              <Icon className="w-4 h-4 mt-0.5 shrink-0" />
              <span className="flex-1">{t.message}</span>
              {t.action && (
                <button
                  type="button"
                  onClick={() => {
                    const run = t.action!.onClick;
                    dismiss(t.id);
                    run();
                  }}
                  className="min-h-11 px-2 -my-2 font-semibold underline underline-offset-2 shrink-0"
                >
                  {t.action.label}
                </button>
              )}
              <button
                onClick={() => dismiss(t.id)}
                className="opacity-70 hover:opacity-100"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
