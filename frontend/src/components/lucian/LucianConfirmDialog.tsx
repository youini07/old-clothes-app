/* Lucian UX/UI Prompt #436 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#436 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Trash2 } from 'lucide-react';
import { ConfirmContext, type ConfirmFn, type ConfirmOptions } from './lucianFeedbackContext';

interface PendingConfirm extends ConfirmOptions {
  resolve: (confirmed: boolean) => void;
}

export const LucianConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  const confirm = useCallback<ConfirmFn>((options) => {
    return new Promise<boolean>((resolve) => {
      setPending((prev) => {
        if (prev) prev.resolve(false);
        return { ...options, resolve };
      });
    });
  }, []);

  const settle = useCallback((accepted: boolean) => {
    setPending((prev) => {
      if (prev) prev.resolve(accepted);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!pending) return;
    cancelBtnRef.current?.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        settle(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pending, settle]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {pending && (
        <div
          className="ux u436-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) settle(false);
          }}
        >
          <div
            className={`u436-d ${pending.tone === 'accent' ? 'is-accent' : ''}`}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="lucian-confirm-title"
            aria-describedby="lucian-confirm-desc"
          >
            <div className="u436-ic" aria-hidden="true">
              {pending.tone === 'accent' ? <AlertCircle size={26} /> : <Trash2 size={24} />}
            </div>
            <h3 id="lucian-confirm-title">{pending.title}</h3>
            <p id="lucian-confirm-desc">{pending.description}</p>
            <div className="u436-bs">
              <button
                ref={cancelBtnRef}
                type="button"
                className="u436-no"
                onClick={() => settle(false)}
              >
                {pending.cancelLabel || '취소'}
              </button>
              <button type="button" className="u436-ok" onClick={() => settle(true)}>
                {pending.confirmLabel || '확인'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
};
