/* Lucian UX/UI Prompt #435 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#435 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Info, X } from 'lucide-react';
import {
  ToastContext,
  type ToastContextValue,
  type ToastOptions,
  type ToastTone,
} from './lucianFeedbackContext';

interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
  durationMs: number;
}

export const LucianToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: string) => {
    const existing = timersRef.current.get(id);
    if (existing) {
      clearTimeout(existing);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, options?: ToastOptions) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const tone = options?.tone || 'info';
      const durationMs = options?.durationMs ?? 3800;

      setToasts((prev) => [...prev.slice(-2), { id, message, tone, durationMs }]);

      const timer = setTimeout(() => {
        dismiss(id);
      }, durationMs);
      timersRef.current.set(id, timer);
    },
    [dismiss]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const api: ToastContextValue = {
    showToast,
    success: (message, durationMs) => showToast(message, { tone: 'success', durationMs }),
    error: (message, durationMs) => showToast(message, { tone: 'error', durationMs: durationMs ?? 4800 }),
    warn: (message, durationMs) => showToast(message, { tone: 'warn', durationMs: durationMs ?? 4500 }),
    info: (message, durationMs) => showToast(message, { tone: 'info', durationMs }),
  };

  return (
    <ToastContext.Provider value={api}>
      {children}
      {toasts.length > 0 && (
        <div className="ux u435-portal" role="region" aria-live="polite" aria-label="알림 메시지">
          <div className="u435-stack">
            {toasts.map((toast) => (
              <div key={toast.id} className={`u435-toast is-${toast.tone}`} role="status">
                <span className="u435-ic" aria-hidden="true">
                  {toast.tone === 'success' && <Check size={14} strokeWidth={2.8} />}
                  {toast.tone === 'error' && <X size={14} strokeWidth={2.8} />}
                  {toast.tone === 'warn' && <AlertTriangle size={13} strokeWidth={2.5} />}
                  {toast.tone === 'info' && <Info size={14} strokeWidth={2.5} />}
                </span>
                <div className="u435-tx-wrap">
                  <div className="u435-tx-msg">{toast.message}</div>
                </div>
                <button
                  type="button"
                  className="u435-x"
                  onClick={() => dismiss(toast.id)}
                  aria-label="알림 닫기"
                >
                  <X size={13} />
                </button>
                <span className="u435-pb" aria-hidden="true">
                  <i style={{ animationDuration: `${toast.durationMs}ms` }} />
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
};
