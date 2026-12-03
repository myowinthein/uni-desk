'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { MODELS, type ModelId } from '../constants';
import { ChatActionIcon } from './ChatActionIcon';
import { useAnchoredPopover } from '@/app/components/use-anchored-popover';

export function ChatModelSelector({ selectedModel, defaultModelLabel = 'Default model', disabled = false, saving = false, onSelect }: {
  selectedModel?: ModelId;
  defaultModelLabel?: string;
  disabled?: boolean;
  saving?: boolean;
  onSelect: (model?: ModelId) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useAnchoredPopover<HTMLFieldSetElement>(toggleRef, open, 'end');
  const label = saving ? 'Saving model…' : 'Choose Gemini model';

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  function closeAndRestoreFocus() {
    setOpen(false);
    toggleRef.current?.focus();
  }

  return (
    <div
      ref={containerRef}
      className="chat-model-control"
      onBlur={(event) => {
        const nextFocus = event.relatedTarget;
        if (nextFocus && !event.currentTarget.contains(nextFocus)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) closeAndRestoreFocus();
      }}
    >
      <ChatActionIcon
        className="chat-model-trigger"
        ref={toggleRef}
        label={label}
        pending={saving}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-disabled={disabled || undefined}
        onClick={() => { if (!disabled) setOpen(!open); }}
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M12 3c1.4 5.1 3.9 7.6 9 9-5.1 1.4-7.6 3.9-9 9-1.4-5.1-3.9-7.6-9-9 5.1-1.4 7.6-3.9 9-9Z" />
        </svg>
      </ChatActionIcon>
      {open && (
        <fieldset id={id} ref={popoverRef} className="chat-model-popover">
          <legend className="sr-only">Gemini model</legend>
          {[undefined, ...MODELS].map(model => (
            <label key={model ?? 'default'} className="chat-model-option">
              <input type="radio" name={id} value={model ?? 'default'}
                disabled={disabled}
                checked={model === selectedModel}
                onChange={() => {
                  onSelect(model);
                  closeAndRestoreFocus();
                }}
                onClick={() => { if (model === selectedModel) closeAndRestoreFocus(); }} />
              {model ?? `Use ${defaultModelLabel.toLowerCase()}`}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
