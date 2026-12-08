'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useAnchoredPopover } from './use-anchored-popover';

export function DeskNavDisclosure({ className, label, accessibleName, contentKey, disabled = false, showChevron = true, align = 'end', children }: {
  className?: string;
  label: ReactNode;
  accessibleName?: string;
  contentKey?: string;
  disabled?: boolean;
  showChevron?: boolean;
  align?: 'start' | 'end';
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useAnchoredPopover<HTMLDivElement>(trigger, open, align, contentKey);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  function close() {
    if (container.current?.contains(document.activeElement)) trigger.current?.focus();
    setOpen(false);
  }

  return (
    <div ref={container} className={className}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={event => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          close();
        }
      }}>
      <button ref={trigger} type="button" className="desk-nav-disclosure-toggle" aria-label={accessibleName}
        aria-controls={id} aria-expanded={open} aria-disabled={disabled || undefined}
        onClick={() => { if (!disabled) setOpen(value => !value); }}>
        {label}
        {showChevron && <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="m6 9 6 6 6-6" />
        </svg>}
      </button>
      <div ref={panel} id={id} className="desk-nav-disclosure-panel" hidden={!open}>
        {children(close)}
      </div>
    </div>
  );
}
