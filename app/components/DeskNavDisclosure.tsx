'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useAnchoredPopover } from './use-anchored-popover';

export function DeskNavDisclosure({ className, label, accessibleName, contentKey, disabled = false, showChevron = true,
  align = 'end', showOnHover = false, open: controlledOpen, onOpenChange, children }: {
  className?: string;
  label: ReactNode;
  accessibleName?: string;
  contentKey?: string;
  disabled?: boolean;
  showChevron?: boolean;
  align?: 'start' | 'end';
  showOnHover?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: (close: () => void) => ReactNode;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = onOpenChange ?? setLocalOpen;
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useAnchoredPopover<HTMLDivElement>(trigger, open, align, contentKey);
  const hoverClose = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => () => clearTimeout(hoverClose.current), []);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const closePreview = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    if (showOnHover) document.addEventListener('keydown', closePreview);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      if (showOnHover) document.removeEventListener('keydown', closePreview);
    };
  }, [open, showOnHover, setOpen]);

  function showPreview() {
    if (disabled) return;
    clearTimeout(hoverClose.current);
    setOpen(true);
  }

  function close() {
    if (container.current?.contains(document.activeElement)) trigger.current?.focus();
    setOpen(false);
  }

  return (
    <div ref={container} className={className}
      onPointerEnter={showOnHover ? event => { if (event.pointerType === 'mouse') showPreview(); } : undefined}
      onPointerLeave={showOnHover ? event => {
        if (event.pointerType !== 'mouse' || trigger.current?.matches(':focus-visible')) return;
        clearTimeout(hoverClose.current);
        hoverClose.current = setTimeout(() => setOpen(false), 150);
      } : undefined}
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
        onFocus={showOnHover ? event => { if (event.currentTarget.matches(':focus-visible')) showPreview(); } : undefined}
        onClick={() => {
          if (showOnHover) showPreview();
          else if (!disabled) setOpen(!open);
        }}>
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
