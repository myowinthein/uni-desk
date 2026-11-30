'use client';

import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { SessionMode } from '@/lib/types';
import { MODELS, type ModelId } from '../constants';
import { toolbarBtnStyle, popoverItemStyle } from '@/lib/ui-styles';
import { SpinnerIcon } from './SpinnerIcon';
import { MessageLengthHint } from '@/app/components/MessageLengthHint';
import { messageTooLong } from '@/lib/message-limits';

interface ChatInputProps {
  inputText: string;
  isLoading: boolean;
  summarizing: boolean;
  hasMessages: boolean;
  selectedModel: ModelId;
  mode: SessionMode;
  textareaRef: RefObject<HTMLTextAreaElement>;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onRequestHuman: () => void;
  onSwitchToAI: () => void;
  onModelSelect: (model: ModelId) => void;
  onSummarize: () => void;
  onEnd: () => void;
  onNewChat: () => void;
}

export function ChatInput({
  inputText,
  isLoading,
  summarizing,
  hasMessages,
  selectedModel,
  mode,
  textareaRef,
  onInputChange,
  onSend,
  onRequestHuman,
  onSwitchToAI,
  onModelSelect,
  onSummarize,
  onEnd,
  onNewChat,
}: ChatInputProps) {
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

  if (mode === 'ended') {
    return (
      <div
        style={{
          flexShrink: 0,
          borderTop: '1px solid var(--border)',
          padding: '20px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 12,
          background: 'var(--bg-surface)',
        }}
      >
        <p style={{ margin: 0, fontSize: 13, color: 'var(--text-4)' }}>
          You&apos;ve ended this conversation.
        </p>
        <button
          onClick={onNewChat}
          style={{
            padding: '9px 20px',
            fontSize: 14,
            fontWeight: 500,
            background: '#2563eb',
            color: '#ffffff',
            border: 'none',
            borderRadius: 8,
            cursor: 'pointer',
            fontFamily: 'inherit',
          }}
        >
          Start new conversation →
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        flexShrink: 0,
        borderTop: '1px solid var(--border)',
        padding: '12px 20px 16px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
        <textarea
          ref={textareaRef}
          placeholder="Message… (Enter to send, Shift+Enter for new line)"
          value={inputText}
          aria-label="Message"
          aria-describedby="guest-message-limit"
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
          style={{
            padding: '8px 18px',
            fontSize: 14,
            fontWeight: 500,
            background: '#2563eb',
            color: '#ffffff',
            border: 'none',
            borderRadius: 8,
            cursor: isLoading || !inputText.trim() ? 'not-allowed' : 'pointer',
            opacity: isLoading || !inputText.trim() ? 0.6 : 1,
            flexShrink: 0,
            minHeight: 42,
          }}
        >
          Send
        </button>
      </div>

      <MessageLengthHint id="guest-message-limit" value={inputText} composing={composing} />

      <div className="chat-toolbar">
        {hasMessages && <button
          onClick={onSummarize}
          disabled={summarizing}
          style={{ ...toolbarBtnStyle, opacity: summarizing ? 0.6 : 1, cursor: summarizing ? 'not-allowed' : 'pointer' }}
        >
          {summarizing ? (
            <>
              <SpinnerIcon style={{ width: 12, height: 12 }} />
              Summarizing…
            </>
          ) : (
            <>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="8" y1="6" x2="21" y2="6" />
                <line x1="8" y1="12" x2="21" y2="12" />
                <line x1="8" y1="18" x2="21" y2="18" />
                <line x1="3" y1="6" x2="3.01" y2="6" />
                <line x1="3" y1="12" x2="3.01" y2="12" />
                <line x1="3" y1="18" x2="3.01" y2="18" />
              </svg>
              Summary
            </>
          )}
        </button>}

        {mode === 'ai' && (
          <button onClick={onRequestHuman} style={toolbarBtnStyle}>
            💬 Talk to human
          </button>
        )}
        {(mode === 'requested' || mode === 'human') && (
          <button onClick={onSwitchToAI} style={toolbarBtnStyle}>
            🤖 Switch to AI
          </button>
        )}

        <button
          onClick={onEnd}
          style={{ ...toolbarBtnStyle, color: 'var(--danger)', borderColor: 'var(--danger-br)' }}
        >
          End chat
        </button>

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
            ref={modelToggleRef}
            aria-expanded={modelOpen}
            onClick={() => setModelOpen((p) => !p)}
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
            {selectedModel}
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
          {modelOpen && (
            <div className="chat-model-popover">
              <div
                style={{
                  padding: '6px 12px 8px',
                  fontSize: 11,
                  fontWeight: 600,
                  color: 'var(--text-4)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                }}
              >
                Model
              </div>
              {MODELS.map((m) => (
                <button
                  key={m}
                  onClick={() => {
                    onModelSelect(m);
                    setModelOpen(false);
                    modelToggleRef.current?.focus();
                  }}
                  style={{
                    ...popoverItemStyle,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontWeight: m === selectedModel ? 600 : 400,
                    color: m === selectedModel ? 'var(--accent)' : 'var(--text)',
                  }}
                >
                  <span
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: '50%',
                      border: `2px solid ${m === selectedModel ? 'var(--accent)' : 'var(--field-border)'}`,
                      background: m === selectedModel ? 'var(--accent)' : 'transparent',
                      flexShrink: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {m === selectedModel && (
                      <span style={{ width: 5, height: 5, borderRadius: '50%', background: 'var(--bg)', display: 'block' }} />
                    )}
                  </span>
                  {m}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
