import type { SessionMode } from '@/lib/types';
import { PendingButton } from '@/app/components/PendingButton';
import { ChatActionGlyph } from './ChatActionGlyph';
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
        <ChatActionGlyph action={mode === 'ai' ? 'staff' : 'return'} />
      </ChatActionIcon>}
      {hasMessages && <ChatActionIcon disabled={busy || summaryDisabled} pending={summarizing} onClick={onSummarize}
        label={summarizing ? 'Summarizing…' : 'Summarize conversation'}>
        <ChatActionGlyph action="summary" />
      </ChatActionIcon>}
      {mode !== 'ended' && <ChatMoreActions directEnd disabled={busy} ending={ending} onEnd={onEnd} />}
    </div>}
  </header>;
}
