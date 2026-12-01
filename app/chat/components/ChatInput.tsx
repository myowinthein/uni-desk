'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { SessionMode } from '@/lib/types';
import { MODELS, type ModelId } from '../constants';
import { toolbarBtnStyle } from '@/lib/ui-styles';
import { MessageLengthHint } from '@/app/components/MessageLengthHint';
import { messageTooLong } from '@/lib/message-limits';

interface ChatInputProps {
  inputText: string;
  isLoading: boolean;
  selectedModel?: ModelId;
  defaultModelLabel?: string;
  modelLabel?: string;
  savingModel?: boolean;
  mode: SessionMode;
  textareaRef: RefObject<HTMLTextAreaElement>;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onModelSelect: (model?: ModelId) => void;
}

export function ChatInput({
  inputText,
  isLoading,
  selectedModel,
  defaultModelLabel = 'Default model',
  modelLabel,
  savingModel = false,
  mode,
  textareaRef,
  onInputChange,
  onSend,
  onModelSelect,
}: ChatInputProps) {
  const modelId = useId();
  const [modelOpen, setModelOpen] = useState(false);
  const [composing, setComposing] = useState(false);
  const modelContainerRef = useRef<HTMLDivElement>(null);
  const modelToggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!modelOpen) return;
    const handler = (e: PointerEvent) => {
      if (!modelContainerRef.current?.contains(e.target as Node)) setModelOpen(false);
    };
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, [modelOpen]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    onInputChange(e.target.value);
    const ta = e.target;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
  };

  const send = () => {
    if (messageTooLong(inputText)) {
      textareaRef.current?.focus();
      return;
    }
    onSend();
  };

  if (mode === 'ended') return null;

  return (
    <div className="desk-composer">
      <div className="desk-composer-input" style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
        <textarea
          ref={textareaRef}
          placeholder={mode === 'ai' ? 'Ask about a university…' : 'Add a note for staff…'}
          value={inputText}
          aria-label="Message"
          aria-describedby="guest-message-keys guest-message-limit"
          aria-invalid={!composing && messageTooLong(inputText) || undefined}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onChange={handleChange}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          disabled={isLoading}
          rows={1}
          style={{
            flex: 1,
            padding: '10px 14px',
            fontSize: 15,
            minWidth: 0,
            border: '1px solid var(--field-border)',
            borderRadius: 8,
            resize: 'none',
            fontFamily: 'inherit',
            lineHeight: 1.5,
            minHeight: 42,
            maxHeight: 120,
            overflowY: 'auto',
            color: 'var(--text)',
            background: 'var(--bg)',
          }}
        />
        <button
          onClick={send}
          disabled={isLoading || !inputText.trim()}
          className="desk-primary"
        >
          Send
        </button>
      </div>

      <span id="guest-message-keys" className="sr-only">Press Enter to send. Use Shift and Enter for a new line.</span>
      <MessageLengthHint id="guest-message-limit" value={inputText} composing={composing} />

      <div className="chat-toolbar">
        <div
          ref={modelContainerRef}
          className="chat-model-control"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setModelOpen(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && modelOpen) {
              setModelOpen(false);
              modelToggleRef.current?.focus();
            }
          }}
        >
          <button
            type="button"
            ref={modelToggleRef}
            aria-expanded={modelOpen}
            aria-disabled={isLoading || undefined}
            aria-busy={savingModel || undefined}
            onClick={() => { if (!isLoading) setModelOpen((p) => !p); }}
            style={{
              ...toolbarBtnStyle,
              borderColor: modelOpen ? 'var(--text-3)' : 'var(--field-border)',
              color: modelOpen ? 'var(--text)' : 'var(--text-3)',
              whiteSpace: 'normal',
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14M4.93 4.93a10 10 0 0 0 0 14.14" />
            </svg>
            {savingModel ? 'Saving model…' : [modelLabel, selectedModel ?? defaultModelLabel].filter(Boolean).join(' · ')}
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
          {modelOpen && (
            <fieldset className="chat-model-popover chat-model-options">
              <legend className="sr-only">{modelLabel ?? 'Gemini model'}</legend>
              {[undefined, ...MODELS].map(model => (
                <label key={model ?? 'default'} className="chat-model-option">
                  <input type="radio" name={modelId} value={model ?? 'default'}
                    disabled={isLoading}
                    checked={model === selectedModel}
                    onChange={() => onModelSelect(model)}
                    onClick={() => {
                      setModelOpen(false);
                      modelToggleRef.current?.focus();
                    }} />
                  {model ?? `Use ${defaultModelLabel.toLowerCase()}`}
                </label>
              ))}
            </fieldset>
          )}
        </div>
      </div>
    </div>
  );
}
