import type { ReactNode } from 'react';

export function WorkspaceFeedback({ message, children }: { message?: string; children?: ReactNode }) {
  if (!message && !children) return null;

  return <div className={message ? 'workspace-feedback workspace-error' : 'workspace-feedback'}>
    {message && <p role="alert">{message}</p>}
    {children}
  </div>;
}
