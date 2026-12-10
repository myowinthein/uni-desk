'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type ToastTone = 'success' | 'error';
type ShowToast = (message: string, tone?: ToastTone) => () => void;

const ToastContext = createContext<ShowToast | null>(null);
const nextPageToastKey = 'uni-desk:next-page-toast';

export function showToastOnNextPage(message: string) {
  try {
    sessionStorage.setItem(nextPageToastKey, JSON.stringify({ message, expiresAt: Date.now() + 15_000 }));
  } catch {
    // The action can still finish if browser storage is unavailable.
  }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone }>();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const nextId = useRef(0);
  const showToast = useCallback<ShowToast>((message, tone = 'success') => {
    const id = ++nextId.current;
    setToast({ id, message, tone });
    return () => setToast(current => current?.id === id ? undefined : current);
  }, []);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(nextPageToastKey);
      if (!saved) return;
      sessionStorage.removeItem(nextPageToastKey);
      const { message, expiresAt } = JSON.parse(saved);
      if (typeof message === 'string' && typeof expiresAt === 'number' && expiresAt > Date.now()) showToast(message);
    } catch {
      // Stale or unavailable browser storage does not affect other toasts.
    }
  }, [showToast]);

  const dismiss = useCallback(() => {
    setToast(undefined);
    setHovered(false);
    setFocused(false);
  }, []);

  useEffect(() => {
    if (!toast || toast.tone === 'error' || hovered || focused) return;
    const timer = window.setTimeout(() => {
      setToast((current) => current?.id === toast.id ? undefined : current);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [toast, hovered, focused]);

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      <div className={toast ? 'action-toast animate-fade-in' : 'action-toast'} data-visible={Boolean(toast)} data-tone={toast?.tone}
        onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)} onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
        }}>
        {toast?.tone === 'error' && <span aria-hidden="true" className="action-toast-error-icon" />}
        {toast?.tone === 'success' && <svg aria-hidden="true" className="action-toast-icon" width="18" height="18"
          viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m5 12 4 4L19 6" />
        </svg>}
        <div>
          <div role="status" aria-atomic="true">
            {toast?.tone === 'success' && <span key={toast.id}>{toast.message}</span>}
          </div>
          <div role="alert" aria-atomic="true">
            {toast?.tone === 'error' && <span key={toast.id}>{toast.message}</span>}
          </div>
        </div>
        {toast && <button type="button" className="action-toast-dismiss" aria-label="Dismiss notification" onClick={dismiss}>
          <span aria-hidden="true">×</span>
        </button>}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const showToast = useContext(ToastContext);
  if (!showToast) throw new Error('useToast must be used within ToastProvider');
  return showToast;
}
