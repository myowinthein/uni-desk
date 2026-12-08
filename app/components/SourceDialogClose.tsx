import type { ComponentPropsWithoutRef } from 'react';

export function SourceDialogClose({ label = 'Close', ...props }: Pick<ComponentPropsWithoutRef<'button'>, 'autoFocus' | 'disabled' | 'onClick'> & { label?: string }) {
  return <button {...props} type="button" className="source-dialog-close" aria-label={label} title={label}>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  </button>;
}
