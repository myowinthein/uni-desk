import type { ReactNode } from 'react';
import type { SessionMode } from '@/lib/types';
import { ConversationEndAction } from './ConversationEndAction';
import { SpinnerIcon } from './SpinnerIcon';

const labels: Record<SessionMode, string> = {
  ai: 'AI handling', requested: 'Waiting for staff', human: 'Staff handling', ended: 'Ended',
};

export function ChatHeader({ title, mode, hasMessages, busy, summarizing, ending, resuming, modelSelector, onSummarize, onRequestHuman, onSwitchToAI, onEnd, onResume }: {
  title: string;
  mode: SessionMode;
  hasMessages: boolean;
  busy: boolean;
  summarizing: boolean;
  ending?: boolean;
  resuming?: boolean;
  modelSelector?: ReactNode;
  onSummarize: () => void;
  onRequestHuman: () => void;
  onSwitchToAI: () => void;
  onEnd: () => void;
  onResume?: () => void;
}) {
  return <header className="desk-chat-header">
    <div className="desk-chat-identity">
      <div className="desk-chat-heading">
        <h1 title={title}>{title}</h1>
        <span className="staff-status" data-mode={mode} role="status">{labels[mode]}</span>
      </div>
      {mode !== 'ended' && modelSelector}
    </div>
    {(hasMessages || (mode === 'ended' && onResume)) && <div className="chat-toolbar" aria-label="Conversation actions">
      {hasMessages && <button type="button" className="workspace-button" disabled={busy} onClick={onSummarize}>
        {summarizing && <SpinnerIcon />}{summarizing ? 'Summarizing…' : 'Summary'}
      </button>}
      {mode === 'ended' && onResume && <button type="button" className="workspace-button" disabled={busy} onClick={onResume}>
        {resuming && <SpinnerIcon />}{resuming ? 'Resuming…' : 'Resume chat'}
      </button>}
      {mode !== 'ended' && <>
        <button type="button" className="workspace-button" disabled={busy}
          onClick={mode === 'ai' ? onRequestHuman : onSwitchToAI}>
          {mode === 'ai' ? 'Ask for staff' : 'Back to AI'}
        </button>
        <ConversationEndAction disabled={busy} ending={ending} onEnd={onEnd} />
      </>}
    </div>}
  </header>;
}
