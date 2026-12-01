'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { SpinnerIcon } from './SpinnerIcon';
import { useAnchoredPopover } from '@/app/components/use-anchored-popover';

export function ChatMoreActions({ disabled, summarizing, ending, onSummarize, onEnd }: {
  disabled?: boolean;
  summarizing?: boolean;
  ending?: boolean;
  onSummarize?: () => void;
  onEnd?: () => void;
}) {
  const id = useId();
  const [panel, setPanel] = useState<'closed' | 'actions' | 'confirm'>('closed');
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const open = panel !== 'closed';
  const popoverRef = useAnchoredPopover<HTMLDivElement>(triggerRef, open, 'end', panel);
  const pendingLabel = summarizing ? 'Summarizing…' : ending ? 'Ending…' : undefined;
  const unavailable = disabled || Boolean(pendingLabel);

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setPanel('closed');
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  function closeAndRestoreFocus() {
    setPanel('closed');
    triggerRef.current?.focus();
  }

  if (!onSummarize && !onEnd) return null;

  return (
    <div ref={containerRef}
      onBlur={event => {
        const target = event.relatedTarget;
        if (target && !event.currentTarget.contains(target)) setPanel('closed');
      }}
      onKeyDown={event => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          closeAndRestoreFocus();
        }
      }}>
      <button type="button" className="chat-more-actions-toggle" ref={triggerRef}
        aria-label={pendingLabel ?? 'More chat actions'} title={pendingLabel ?? 'More chat actions'}
        aria-expanded={open} aria-controls={id} aria-disabled={(unavailable && !open) || undefined} aria-busy={Boolean(pendingLabel) || undefined}
        onClick={() => { if (!unavailable || open) setPanel(open ? 'closed' : 'actions'); }}>
        {pendingLabel ? <><SpinnerIcon /><span>{pendingLabel}</span></> :
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <circle cx="5" cy="12" r="1.75" /><circle cx="12" cy="12" r="1.75" /><circle cx="19" cy="12" r="1.75" />
          </svg>}
      </button>
      <div id={id} ref={popoverRef} className="chat-more-actions-panel" hidden={!open}>
        {panel === 'confirm' && onEnd ? <div className="chat-end-confirmation" role="group" aria-label="Confirm end chat">
          <p>Finish this conversation?</p>
          <button type="button" className="workspace-button" autoFocus onClick={closeAndRestoreFocus}>Keep chatting</button>
          <button type="button" className="workspace-button chat-end-button" disabled={unavailable} onClick={() => {
            closeAndRestoreFocus();
            onEnd();
          }}>End chat</button>
        </div> : <>
          {onSummarize && <button type="button" className="chat-more-action" disabled={unavailable} onClick={() => {
            closeAndRestoreFocus();
            onSummarize();
          }}>Summary</button>}
          {onEnd && <button type="button" className="chat-more-action chat-end-button" disabled={unavailable}
            onClick={() => setPanel('confirm')}>End chat</button>}
        </>}
      </div>
    </div>
  );
}
