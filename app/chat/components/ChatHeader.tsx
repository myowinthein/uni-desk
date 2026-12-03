import type { ReactNode } from 'react';
import type { SessionMode } from '@/lib/types';
import { PendingButton } from '@/app/components/PendingButton';
import { ChatMoreActions } from './ChatMoreActions';
import { ChatTitle } from './ChatTitle';

const labels: Record<SessionMode, string> = {
  ai: 'AI handling', requested: 'Waiting for staff', human: 'Staff handling', ended: 'Ended',
};

export function ChatHeader({ title, mode, hasMessages, busy, summarizing, ending, resuming, handoff, modelSelector, onSummarize, onRequestHuman, onSwitchToAI, onEnd, onResume }: {
  title: string;
  mode: SessionMode;
  hasMessages: boolean;
  busy: boolean;
  summarizing: boolean;
  ending?: boolean;
  resuming?: boolean;
  handoff?: 'request' | 'return';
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
        <ChatTitle title={title} />
        <span className="staff-status" data-mode={mode} role="status">{labels[mode]}</span>
      </div>
      {mode !== 'ended' && modelSelector}
    </div>
    {(hasMessages || (mode === 'ended' && onResume)) && <div className="chat-toolbar" role="group" aria-label="Conversation actions">
      {mode === 'ended' && onResume && <PendingButton className="workspace-button" disabled={busy}
        pending={Boolean(resuming)} pendingLabel="Resuming…" onClick={onResume}>Resume chat</PendingButton>}
      {mode !== 'ended' && <PendingButton className="workspace-button" disabled={busy}
        pending={Boolean(handoff)} pendingLabel={handoff === 'request' ? 'Requesting staff…' : 'Returning to AI…'}
        onClick={mode === 'ai' ? onRequestHuman : onSwitchToAI}>
        {mode === 'ai' ? 'Ask for staff' : 'Back to AI'}
      </PendingButton>}
      <ChatMoreActions disabled={busy} summarizing={summarizing} ending={ending}
        onSummarize={hasMessages ? onSummarize : undefined} onEnd={mode !== 'ended' ? onEnd : undefined} />
    </div>}
  </header>;
}
