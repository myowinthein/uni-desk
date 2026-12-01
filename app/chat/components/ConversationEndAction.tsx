'use client';

import { useRef, useState } from 'react';
import { SpinnerIcon } from './SpinnerIcon';

export function ConversationEndAction({ disabled, ending, onEnd }: {
  disabled?: boolean;
  ending?: boolean;
  onEnd: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  function cancel() {
    setConfirming(false);
    button.current?.focus();
  }

  return (
    <div className="chat-end-action" onKeyDown={event => {
      if (confirming && event.key === 'Escape') {
        event.preventDefault();
        cancel();
      }
    }}>
      <button ref={button} type="button" className="workspace-button chat-end-button"
        aria-expanded={confirming} disabled={disabled || ending}
        onClick={() => setConfirming(value => !value)}>
        {ending && <SpinnerIcon />}
        {ending ? 'Ending…' : 'End chat'}
      </button>
      {confirming && !disabled && (
        <div className="chat-end-confirm" role="group" aria-label="Confirm end chat">
          <span>Finish this conversation?</span>
          <button type="button" className="workspace-button" autoFocus onClick={cancel}>Keep chatting</button>
          <button type="button" className="workspace-button chat-end-button" onClick={() => {
            setConfirming(false);
            button.current?.focus();
            onEnd();
          }}>End chat</button>
        </div>
      )}
    </div>
  );
}
