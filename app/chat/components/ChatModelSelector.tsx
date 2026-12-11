'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { isAvailableGeminiModel, type GeminiModel, type ModelId } from '@/lib/gemini-models';
import { ChatActionIcon } from './ChatActionIcon';
import { SpinnerIcon } from './SpinnerIcon';
import { useAnchoredPopover } from '@/app/components/use-anchored-popover';

export function ChatModelSelector({ selectedModel, defaultModelLabel = 'Default model', disabled = false, saving = false, loadModels, onSelect }: {
  selectedModel?: ModelId;
  defaultModelLabel?: string;
  disabled?: boolean;
  saving?: boolean;
  loadModels: (signal: AbortSignal) => Promise<readonly GeminiModel[]>;
  onSelect: (model?: ModelId) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [models, setModels] = useState<readonly GeminiModel[]>();
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useAnchoredPopover<HTMLFieldSetElement>(toggleRef, open, 'end');
  const label = saving ? 'Saving model…' : 'Choose Gemini model';
  const selected = models && isAvailableGeminiModel(selectedModel, models) ? selectedModel : undefined;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void loadModels(controller.signal).then(
      next => { if (!controller.signal.aborted) setModels(next); },
      () => { if (!controller.signal.aborted) setLoadError(true); },
    );
    return () => controller.abort();
  }, [attempt, loadModels, open]);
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
        onClick={() => {
          if (!disabled) {
            setModels(undefined);
            setLoadError(false);
            setOpen(!open);
          }
        }}
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="M12 3c1.4 5.1 3.9 7.6 9 9-5.1 1.4-7.6 3.9-9 9-1.4-5.1-3.9-7.6-9-9 5.1-1.4 7.6-3.9 9-9Z" />
        </svg>
      </ChatActionIcon>
      {open && (
        <fieldset id={id} ref={popoverRef} className="chat-model-popover">
          <legend className="sr-only">Gemini model</legend>
          {!models && (loadError ? <div className="chat-model-load-error">
            <p className="chat-sidebar-empty" role="status">Couldn’t load Gemini models.</p>
            <button type="button" className="workspace-button" onClick={() => {
              setLoadError(false);
              setAttempt(value => value + 1);
            }}>Retry</button>
          </div> : <p className="chat-sidebar-empty" role="status"><SpinnerIcon /> Loading models…</p>)}
          {models && [{ id: undefined, label: `Use ${defaultModelLabel.toLowerCase()}` }, ...models].map(model => (
            <label key={model.id ?? 'default'} className="chat-model-option">
              <input type="radio" name={id} value={model.id ?? 'default'}
                disabled={disabled}
                checked={model.id === selected}
                onChange={() => {
                  onSelect(model.id);
                  closeAndRestoreFocus();
                }}
                onClick={() => { if (model.id === selected) closeAndRestoreFocus(); }} />
              {model.label}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
