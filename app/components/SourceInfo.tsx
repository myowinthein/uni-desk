import type { ReactNode } from 'react';
import { DeskNavDisclosure } from './DeskNavDisclosure';

export function SourceInfo({ label, showOnHover, children }: {
  label: string;
  showOnHover?: boolean;
  children: ReactNode;
}) {
  return <DeskNavDisclosure className="workspace-source-info" accessibleName={label} showChevron={false} align="start" showOnHover={showOnHover}
    label={<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5m0-8h.01" />
    </svg>}>
    {() => children}
  </DeskNavDisclosure>;
}
