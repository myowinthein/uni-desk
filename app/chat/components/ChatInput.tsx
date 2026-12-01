'use client';

import { useState } from 'react';
import type { RefObject } from 'react';
import type { SessionMode } from '@/lib/types';
import { MessageLengthHint } from '@/app/components/MessageLengthHint';
import { PendingButton } from '@/app/components/PendingButton';
import { messageTooLong } from '@/lib/message-limits';

interface ChatInputProps {
  inputText: string;
  isLoading: boolean;
  sending?: boolean;
  mode: SessionMode;
  textareaRef: RefObject<HTMLTextAreaElement>;
  onInputChange: (value: string) => void;
  onSend: () => void;
}

export function ChatInput({
  inputText,
  isLoading,
  sending = isLoading,
  mode,
  textareaRef,
  onInputChange,
  onSend,
}: ChatInputProps) {
  const [composing, setComposing] = useState(false);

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
        <PendingButton
          onClick={send}
          disabled={isLoading || !inputText.trim()}
          pending={sending}
          pendingLabel="Sending…"
          className="desk-primary"
        >
          Send
        </PendingButton>
      </div>

      <span id="guest-message-keys" className="sr-only">Press Enter to send. Use Shift and Enter for a new line.</span>
      <MessageLengthHint id="guest-message-limit" value={inputText} composing={composing} />
    </div>
  );
}
