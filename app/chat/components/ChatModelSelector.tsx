'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { MODELS, type ModelId } from '../constants';
import { SpinnerIcon } from './SpinnerIcon';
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
  const label = saving ? 'Saving model…' : `Gemini model, ${selectedModel ?? defaultModelLabel}`;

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
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) closeAndRestoreFocus();
      }}
    >
      <button
        type="button"
        className="chat-model-trigger"
        ref={toggleRef}
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-disabled={disabled || undefined}
        aria-busy={saving || undefined}
        onClick={() => { if (!disabled) setOpen(!open); }}
      >
        {saving ? <SpinnerIcon /> : <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M6 4v5m0 4v7m6-16v10m0 4v2m6-16v3m0 4v9M3 9h6m0 5h6m0-7h6" />
        </svg>}
      </button>
      {open && (
        <fieldset id={id} ref={popoverRef} className="chat-model-popover">
          <legend className="sr-only">Gemini model</legend>
          {[undefined, ...MODELS].map(model => (
            <label key={model ?? 'default'} className="chat-model-option">
              <input type="radio" name={id} value={model ?? 'default'}
                disabled={disabled}
                checked={model === selectedModel}
                onChange={() => onSelect(model)}
                onClick={closeAndRestoreFocus} />
              {model ?? `Use ${defaultModelLabel.toLowerCase()}`}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
