import type { SessionMode } from '@/lib/types';
import { PendingButton } from '@/app/components/PendingButton';
import { ChatActionIcon } from './ChatActionIcon';
import { ChatMoreActions } from './ChatMoreActions';
import { ChatTitle } from './ChatTitle';

const labels: Record<SessionMode, string> = {
  ai: 'AI handling', requested: 'Waiting for staff', human: 'Staff handling', ended: 'Ended',
};

export function ChatHeader({ title, mode, hasMessages, busy, summarizing, summaryDisabled, ending, resuming, handoff, onSummarize, onRequestHuman, onSwitchToAI, onEnd, onResume }: {
  title: string;
  mode: SessionMode;
  hasMessages: boolean;
  busy: boolean;
  summarizing: boolean;
  summaryDisabled?: boolean;
  ending?: boolean;
  resuming?: boolean;
  handoff?: 'request' | 'return';
  onSummarize: () => void;
  onRequestHuman: () => void;
  onSwitchToAI: () => void;
  onEnd: () => void;
  onResume?: () => void;
}) {
  const staffLabel = handoff === 'request' ? 'Requesting staff…' : handoff === 'return' ? 'Returning to AI…'
    : mode === 'ai' ? 'Ask for staff' : 'Back to AI';
  return <header className="desk-chat-header">
    <div className="desk-chat-heading">
      <ChatTitle title={title} />
      <span className="staff-status" data-mode={mode} role="status">{labels[mode]}</span>
    </div>
    {(hasMessages || (mode === 'ended' && onResume)) && <div className="chat-toolbar" role="group" aria-label="Conversation actions">
      {mode === 'ended' && onResume && <PendingButton className="workspace-button" disabled={busy}
        pending={Boolean(resuming)} pendingLabel="Resuming…" onClick={onResume}>Resume chat</PendingButton>}
      {mode !== 'ended' && <ChatActionIcon disabled={busy} pending={Boolean(handoff)} label={staffLabel}
        onClick={mode === 'ai' ? onRequestHuman : onSwitchToAI}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d={mode === 'ai' ? 'M3 14v-2a9 9 0 0 1 18 0v2m0 1v2a3 3 0 0 1-3 3h-4M3 14a2 2 0 0 1 2-2h1a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2Zm18 0a2 2 0 0 0-2-2h-1a1 1 0 0 0-1 1v4a1 1 0 0 0 1 1h1a2 2 0 0 0 2-2Z'
            : 'M9 15 4 10l5-5m-5 5h11a4 4 0 0 1 4 4v4'} />
        </svg>
      </ChatActionIcon>}
      {hasMessages && <ChatActionIcon disabled={busy || summaryDisabled} pending={summarizing} onClick={onSummarize}
        label={summarizing ? 'Summarizing…' : 'Summarize conversation'}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10Zm0 0v7h7M8 14h8m-8 3h6" />
        </svg>
      </ChatActionIcon>}
      {mode !== 'ended' && <ChatMoreActions directEnd disabled={busy} ending={ending} onEnd={onEnd} />}
    </div>}
  </header>;
}
