import type { SessionMode } from '@/lib/types';
import { ConversationEndAction } from './ConversationEndAction';
import { SpinnerIcon } from './SpinnerIcon';

const labels: Record<SessionMode, string> = {
  ai: 'AI handling', requested: 'Waiting for staff', human: 'Staff handling', ended: 'Ended',
};

export function ChatHeader({ title, mode, hasMessages, busy, summarizing, ending, onSummarize, onRequestHuman, onSwitchToAI, onEnd }: {
  title: string;
  mode: SessionMode;
  hasMessages: boolean;
  busy: boolean;
  summarizing: boolean;
  ending?: boolean;
  onSummarize: () => void;
  onRequestHuman: () => void;
  onSwitchToAI: () => void;
  onEnd: () => void;
}) {
  return <header className="desk-chat-header">
    <div className="desk-chat-heading"><h1>{title}</h1>
      <span className="staff-status" data-mode={mode}>{labels[mode]}</span>
    </div>
    {hasMessages && <div className="chat-toolbar" aria-label="Conversation actions">
      <button type="button" className="workspace-button" disabled={busy} onClick={onSummarize}>
        {summarizing && <SpinnerIcon />}{summarizing ? 'Summarizing…' : 'Summary'}
      </button>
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
