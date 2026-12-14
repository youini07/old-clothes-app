import { createContext, useContext } from 'react';

export type ToastTone = 'success' | 'error' | 'warn' | 'info';

export interface ToastOptions {
  tone?: ToastTone;
  durationMs?: number;
}

export interface ToastContextValue {
  showToast: (message: string, options?: ToastOptions) => void;
  success: (message: string, durationMs?: number) => void;
  error: (message: string, durationMs?: number) => void;
  warn: (message: string, durationMs?: number) => void;
  info: (message: string, durationMs?: number) => void;
}

export const ToastContext = createContext<ToastContextValue | null>(null);

const FALLBACK_TOAST_API: ToastContextValue = {
  showToast: () => {},
  success: () => {},
  error: () => {},
  warn: () => {},
  info: () => {},
};

export function useLucianToast(): ToastContextValue {
  return useContext(ToastContext) || FALLBACK_TOAST_API;
}

export interface ConfirmOptions {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'accent';
}

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

export const ConfirmContext = createContext<ConfirmFn | null>(null);

export function useLucianConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    return async (opts) => window.confirm(`${opts.title}\n\n${opts.description}`);
  }
  return ctx;
}
