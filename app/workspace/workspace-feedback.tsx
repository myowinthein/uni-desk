import type { ReactNode } from 'react';
import { PendingButton } from '@/app/components/PendingButton';

export function WorkspaceFeedback({ message, children }: { message?: string; children?: ReactNode }) {
  if (!message && !children) return null;

  return <div className={message ? 'workspace-feedback workspace-error' : 'workspace-feedback'}>
    {message && <p role="alert">{message}</p>}
    {children}
  </div>;
}

export function WorkspaceRetryFeedback({ message, retrying, disabled, onRetry }: {
  message: string; retrying: boolean; disabled?: boolean; onRetry: () => void;
}) {
  return <WorkspaceFeedback message={message}>
    <PendingButton className="workspace-button" pending={retrying} pendingLabel="Retrying…"
      disabled={disabled} onClick={onRetry}>Retry</PendingButton>
  </WorkspaceFeedback>;
}
