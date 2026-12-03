'use client';

import { useEffect, useId, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import type { SessionMode } from '@/lib/types';
import { MessageLengthHint } from '@/app/components/MessageLengthHint';
import { PendingButton } from '@/app/components/PendingButton';
import { messageTooLong } from '@/lib/message-limits';

interface ChatInputProps {
  inputText: string;
  isLoading: boolean;
  sending?: boolean;
  mode: SessionMode;
  placeholder?: string;
  inputLabel?: string;
  modelSelector?: ReactNode;
  textareaRef: RefObject<HTMLTextAreaElement>;
  onInputChange: (value: string) => void;
  onSend: () => void;
}

export function ChatInput({
  inputText,
  isLoading,
  sending = isLoading,
  mode,
  placeholder = mode === 'ai' ? 'Ask about universities, programs, or admissions…' : 'Add a note for staff…',
  inputLabel = 'Message',
  modelSelector,
  textareaRef,
  onInputChange,
  onSend,
}: ChatInputProps) {
  const [composing, setComposing] = useState(false);
  const id = useId();
  const overLimit = messageTooLong(inputText);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [inputText, mode, textareaRef]);

  const send = () => {
    if (overLimit) {
      textareaRef.current?.focus();
      return;
    }
    onSend();
  };

  if (mode === 'ended') return null;
  const lengthHint = <MessageLengthHint id={`${id}-limit`} value={inputText} composing={composing} />;

  return (
    <div className="desk-composer">
      <div className="desk-composer-input">
        <textarea
          ref={textareaRef}
          placeholder={placeholder}
          value={inputText}
          aria-label={inputLabel}
          aria-describedby={`${id}-keys ${id}-limit`}
          aria-invalid={(!composing && overLimit) || undefined}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          disabled={isLoading}
          rows={1}
        />
        <PendingButton
          onClick={send}
          disabled={isLoading || !inputText.trim() || overLimit}
          pending={sending}
          pendingLabel="Sending…"
          className="desk-primary"
        >
          Send
        </PendingButton>
      </div>

      <span id={`${id}-keys`} className="sr-only">Press Enter to send. Use Shift and Enter for a new line.</span>
      {modelSelector ? <div className="desk-composer-options">{modelSelector}{lengthHint}</div> : lengthHint}
    </div>
  );
}
