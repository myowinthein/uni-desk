'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useAnchoredPopover } from '@/app/components/use-anchored-popover';
import { ChatActionIcon } from './ChatActionIcon';

export function ChatMoreActions({ disabled, ending, onEnd }: {
  disabled?: boolean;
  ending?: boolean;
  onEnd: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useAnchoredPopover<HTMLDivElement>(triggerRef, open, 'end');
  const unavailable = disabled || Boolean(ending);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  function closeAndRestoreFocus() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <div ref={containerRef}
      onBlur={event => {
        const target = event.relatedTarget;
        if (target && !event.currentTarget.contains(target)) setOpen(false);
      }}
      onKeyDown={event => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          closeAndRestoreFocus();
        }
      }}>
      <ChatActionIcon className="chat-end-icon" ref={triggerRef}
        label={ending ? 'Ending…' : 'End chat'} pending={ending} aria-expanded={open} aria-controls={id}
        disabled={unavailable && !open} onClick={() => setOpen(!open)}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="12" cy="12" r="9" /><rect x="9" y="9" width="6" height="6" rx=".75" />
        </svg>
      </ChatActionIcon>
      <div id={id} ref={popoverRef} className="chat-more-actions-panel" hidden={!open}
        role="group" aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`}>
        {open && <>
          <p id={`${id}-title`}><strong>End this chat?</strong></p>
          <p id={`${id}-description`}>You can resume this chat before the workspace expires.</p>
          <div className="workspace-actions">
            <button type="button" className="workspace-button" autoFocus onClick={closeAndRestoreFocus}>Keep chatting</button>
            <button type="button" className="workspace-button workspace-danger" disabled={unavailable} onClick={() => {
              closeAndRestoreFocus();
              onEnd();
            }}>End chat</button>
          </div>
        </>}
      </div>
    </div>
  );
}
