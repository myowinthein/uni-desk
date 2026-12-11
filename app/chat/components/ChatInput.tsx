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
  sendDisabled?: boolean;
  inputDisabled?: boolean;
  disabledReason?: string;
  allowDraftWhileLoading?: boolean;
  pendingLabel?: string;
  mode: SessionMode;
  placeholder?: string;
  inputLabel?: string;
  modelSelector?: ReactNode;
  feedback?: ReactNode;
  textareaRef: RefObject<HTMLTextAreaElement>;
  onInputChange: (value: string) => void;
  onSend: () => void;
}

function resizeDraft(textarea: HTMLTextAreaElement) {
  textarea.style.height = 'auto';
  textarea.style.height = `${textarea.scrollHeight}px`;
}

export function ChatInput({
  inputText,
  isLoading,
  sending = isLoading,
  sendDisabled = false,
  inputDisabled = false,
  disabledReason,
  allowDraftWhileLoading = false,
  pendingLabel = 'Sending…',
  mode,
  placeholder = mode === 'ai' ? 'e.g. Which courses offer a placement year?' : 'e.g. Can you help with my UCAS application?',
  inputLabel = 'Message',
  modelSelector,
  feedback,
  textareaRef,
  onInputChange,
  onSend,
}: ChatInputProps) {
  const [composing, setComposing] = useState(false);
  const id = useId();
  const unavailableReason = mode === 'ended' ? undefined : disabledReason;
  const unavailable = inputDisabled || mode === 'ended' || Boolean(unavailableReason);
  const overLimit = messageTooLong(inputText);
  const inputDescription = unavailableReason ? `${id}-unavailable` : unavailable ? undefined : `${id}-keys ${id}-limit`;

  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) resizeDraft(textarea);
  }, [inputText, placeholder, unavailable, unavailableReason, textareaRef]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    let width = textarea.offsetWidth;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (textarea.offsetWidth === width) return;
      width = textarea.offsetWidth;
      cancelAnimationFrame(frame);
      // Defer the height change until after this resize notification.
      frame = requestAnimationFrame(() => resizeDraft(textarea));
    });
    observer.observe(textarea);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [textareaRef]);

  const send = () => {
    if (unavailable || isLoading || sendDisabled) return;
    if (overLimit) {
      textareaRef.current?.focus();
      return;
    }
    onSend();
  };

  return (
    <div className="desk-composer">
      {feedback}
      <div className="desk-composer-input" data-unavailable={unavailable || undefined}>
        <textarea
          ref={textareaRef}
          placeholder={unavailableReason ?? (unavailable ? undefined : placeholder)}
          value={unavailable ? '' : inputText}
          aria-label={inputLabel}
          aria-describedby={inputDescription}
          aria-invalid={(!unavailable && !composing && overLimit) || undefined}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          disabled={unavailable || (isLoading && !allowDraftWhileLoading)}
          rows={1}
        />
        <div className="desk-composer-actions">
          {!unavailable && modelSelector}
          <PendingButton
            onClick={send}
            disabled={unavailable || isLoading || sendDisabled || !inputText.trim() || overLimit}
            pending={!unavailable && sending}
            pendingLabel={pendingLabel}
            className="desk-primary"
          >
            Send
          </PendingButton>
        </div>
      </div>

      {unavailableReason && <span id={`${id}-unavailable`} className="sr-only">{unavailableReason}</span>}
      {!unavailable && <>
        <span id={`${id}-keys`} className="sr-only">Press Enter to send. Use Shift and Enter for a new line.</span>
        <MessageLengthHint id={`${id}-limit`} value={inputText} composing={composing} />
      </>}
    </div>
  );
}
