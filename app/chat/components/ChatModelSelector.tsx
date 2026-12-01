'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { toolbarBtnStyle } from '@/lib/ui-styles';
import { MODELS, type ModelId } from '../constants';
import { SpinnerIcon } from './SpinnerIcon';

export function ChatModelSelector({ selectedModel, defaultModelLabel = 'Default model', modelLabel, disabled = false, saving = false, onSelect }: {
  selectedModel?: ModelId;
  defaultModelLabel?: string;
  modelLabel?: string;
  disabled?: boolean;
  saving?: boolean;
  onSelect: (model?: ModelId) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const modelName = selectedModel ?? defaultModelLabel;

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
        ref={toggleRef}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-disabled={disabled || undefined}
        aria-busy={saving || undefined}
        onClick={() => { if (!disabled) setOpen(!open); }}
        style={{
          ...toolbarBtnStyle,
          borderColor: open ? 'var(--text-3)' : 'var(--field-border)',
          color: open ? 'var(--text)' : 'var(--text-3)',
          cursor: disabled ? 'not-allowed' : 'pointer',
          whiteSpace: 'normal',
        }}
      >
        {saving ? <SpinnerIcon /> : <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14M4.93 4.93a10 10 0 0 0 0 14.14" />
        </svg>}
        <span>{saving ? 'Saving model…' : modelLabel ? `${modelLabel} · ${modelName}` : modelName}</span>
        <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <fieldset id={id} className="chat-model-popover">
          <legend className="sr-only">{modelLabel ?? 'Gemini model'}</legend>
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
