'use client';

import { useId, useLayoutEffect, useRef, type FormEvent, type ReactNode, type RefObject } from 'react';
import { PendingButton } from './PendingButton';

// Name the target in the question, explain the consequence briefly, and label the button with the action.
export function ConfirmationDialog({ title, description, confirmLabel, pendingLabel, pending, error, children,
  cancelLabel = 'Cancel', confirmTone = 'danger', confirmDisabled, fallbackFocus, onCancel, onConfirm }: {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  pendingLabel: string;
  pending: boolean;
  error?: ReactNode;
  children?: ReactNode;
  cancelLabel?: string;
  confirmTone?: 'danger' | 'primary';
  confirmDisabled?: boolean;
  fallbackFocus?: RefObject<HTMLElement>;
  onCancel: () => void;
  onConfirm: (event: FormEvent<HTMLFormElement>) => void | Promise<void>;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    cancelButton.current?.setAttribute('autofocus', '');
    element.showModal();
    cancelButton.current?.focus();
    return () => {
      element.close();
      if (fallbackFocus) requestAnimationFrame(() => {
        if (document.activeElement === document.body) fallbackFocus.current?.focus();
      });
    };
  }, [fallbackFocus]);

  return <dialog ref={dialog} className="workspace-dialog workspace-confirm-dialog"
    aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} onCancel={event => {
      event.preventDefault();
      if (!pending) onCancel();
    }}>
    <h2 id={`${id}-title`}>{title}</h2>
    <p id={`${id}-description`}>{description}</p>
    <form className="workspace-confirm-form" noValidate onSubmit={event => {
      event.preventDefault();
      if (!pending && !confirmDisabled) void onConfirm(event);
    }}>
      {children}
      {error && <p className="workspace-error" role="alert">{error}</p>}
      <div className="workspace-actions">
        <button ref={cancelButton} type="button" className="workspace-button" disabled={pending} onClick={onCancel}>{cancelLabel}</button>
        <PendingButton type="submit" className={confirmTone === 'primary' ? 'desk-primary' : 'workspace-button workspace-danger'} pending={pending}
          disabled={confirmDisabled} pendingLabel={pendingLabel}>{confirmLabel}</PendingButton>
      </div>
    </form>
  </dialog>;
}
