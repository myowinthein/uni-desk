'use client';

import { memo, useState, useEffect, useRef, useCallback, useContext } from 'react';
import { ReferenceMarkdown } from '@/app/components/ReferenceMarkdown';
import { AnswerSources } from '@/app/chat/components/AnswerSources';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { ConversationSummary } from '@/app/chat/components/ConversationSummary';
import { ChatMessageIdentity } from '@/app/chat/components/ChatMessageIdentity';
import { ChatInput } from '@/app/chat/components/ChatInput';
import { useMessageScroll } from '@/app/chat/components/use-message-scroll';
import { fieldExamples } from '@/app/components/field-examples';
import type { SessionMessage, SessionMode } from '@/lib/types';
import { useEventSource } from '@/lib/use-event-source';
import { PendingButton } from '@/app/components/PendingButton';
import { messageTooLong } from '@/lib/message-limits';
import { adminReadAborted, useAdminData } from '../../admin-data';
import { AdminWorkspaceContext, staffGuestLabel, staffModeLabel } from '../../workspace';

export default function AdminSessionPage({ params }: { params: { id: string } }) {
  return <AdminThread key={params.id} id={params.id} />;
}

type ThreadSnapshot = { messages: SessionMessage[]; mode: SessionMode };

function AdminThread({ id }: { id: string }) {
  const admin = useAdminData();
  const cacheKey = `thread:${id}`;
  const [initial] = useState(() => admin.get<ThreadSnapshot>(cacheKey));
  const workspace = useContext(AdminWorkspaceContext);
  const session = workspace?.sessions.find((item) => item.id === id);
  const [messages, setMessages] = useState<SessionMessage[]>(initial?.messages ?? []);
  const [snapshotState, setSnapshotState] = useState<'loading' | 'ready' | 'error'>(initial ? 'ready' : 'loading');
  const [mode, setMode] = useState<SessionMode>(initial?.mode ?? 'ai');
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [changingMode, setChangingMode] = useState<'human' | 'ai' | 'end'>();
  const [retrying, setRetrying] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [endError, setEndError] = useState('');
  const [summary, setSummary] = useState<string | null>(null);
  const [actionStatus, setActionStatus] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const updatingChat = sending || Boolean(changingMode);
  const { historyRef, onHistoryScroll, followLatest } = useMessageScroll(id, messages);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const threadHeading = useRef<HTMLHeadingElement>(null);
  const pendingReply = useRef<{ id: string; text: string } | null>(null);
  const actionsInFlight = useRef(false);
  const lastTypingSentRef = useRef(0);
  const mounted = useRef(false);
  const historyRevision = useRef(0);
  const liveSnapshot = useRef<ThreadSnapshot | undefined>(initial);

  const acceptSnapshot = useCallback((data: ThreadSnapshot) => {
    const previous = liveSnapshot.current?.messages;
    const reconciled = data.messages.map((message, index) => {
      const existing = previous?.[index];
      return existing && (message === existing || JSON.stringify(existing) === JSON.stringify(message)) ? existing : message;
    });
    const next = { messages: reconciled, mode: data.mode };
    historyRevision.current++;
    liveSnapshot.current = next;
    admin.set(cacheKey, next);
    setMessages(reconciled);
    setMode(data.mode);
    setSnapshotState('ready');
    return next;
  }, [admin, cacheKey]);

  const fetchSession = useCallback(async (force = true) => {
    const revision = historyRevision.current;
    try {
      const data = await admin.read<ThreadSnapshot>(cacheKey, force ? 0 : 20_000, async signal => {
        const response = await admin.request(`/api/admin/sessions/${id}?view=thread`, { signal });
        if (response.status === 404) {
          admin.invalidate(cacheKey, true);
          if (mounted.current) {
            liveSnapshot.current = undefined;
            setMessages([]);
            setSnapshotState('error');
          }
          throw new DOMException('Conversation expired.', 'AbortError');
        }
        if (!response.ok) throw new Error();
        return response.json();
      });
      if (mounted.current && historyRevision.current === revision) return acceptSnapshot(data);
    } catch (failure) {
      if (mounted.current && historyRevision.current === revision && !adminReadAborted(failure)) setSnapshotState('error');
    }
    return historyRevision.current !== revision ? liveSnapshot.current : null;
  }, [acceptSnapshot, admin, cacheKey, id]);

  async function retrySession() {
    setRetrying(true);
    try { await fetchSession(); }
    finally { setRetrying(false); }
  }

  useEffect(() => {
    mounted.current = true;
    void fetchSession(false);
    return () => { mounted.current = false; };
  }, [fetchSession]);

  const threadReset = workspace?.threadReset;
  const resetSeen = useRef(threadReset);
  useEffect(() => {
    if (resetSeen.current === threadReset) return;
    resetSeen.current = threadReset;
    void fetchSession();
  }, [fetchSession, threadReset]);

  useEventSource(`/api/admin/sessions/${id}/stream`, event => {
    try {
      const data: ThreadSnapshot = JSON.parse(event.data);
      if (Array.isArray(data.messages)) acceptSnapshot(data);
    } catch { void fetchSession(); }
  }, () => { void fetchSession(); }, false, undefined, true);

  const handleReplyChange = (value: string) => {
    setInputText(value);
    setActionStatus('');
    if (mode === 'human') {
      const now = Date.now();
      if (now - lastTypingSentRef.current > 1500) {
        lastTypingSentRef.current = now;
        void admin.request(`/api/admin/sessions/${id}/typing`, { method: 'POST' }).catch(() => {});
      }
    }
  };

  const sendMessage = async () => {
    const text = inputText.trim();
    if (!text || actionsInFlight.current || mode !== 'human' || snapshotState !== 'ready') return;
    if (messageTooLong(text)) {
      textareaRef.current?.focus();
      return;
    }
    actionsInFlight.current = true;
    setSending(true);
    setActionError(null);
    setActionStatus('');
    followLatest();
    const clientMessageId = pendingReply.current?.text === text
      ? pendingReply.current.id : crypto.randomUUID();
    pendingReply.current = { id: clientMessageId, text };

    try {
      let saved: { message: SessionMessage; mode: SessionMode } | undefined;
      const revision = historyRevision.current;
      try {
        const response = await admin.request(`/api/admin/sessions/${id}/message`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, clientMessageId, response: 'message' }),
        });
        if (response.status === 401) return;
        if (response.ok) saved = await response.json();
      } catch {
        // The write may have finished even when the response was lost.
      }
      const snapshot = liveSnapshot.current;
      const alreadyVisible = snapshot?.messages.some(message => message.role === 'admin' && message.clientMessageId === clientMessageId);
      const canAppend = Boolean(saved?.message && snapshot && revision === historyRevision.current && !alreadyVisible);
      if (canAppend && saved?.message && snapshot) {
        acceptSnapshot({ messages: [...snapshot.messages, saved.message], mode: saved.mode });
      }
      const latest = saved?.message && (alreadyVisible || canAppend)
        ? liveSnapshot.current : await fetchSession();
      if (saved?.message || latest?.messages.some(message => message.role === 'admin' && message.clientMessageId === clientMessageId)) {
        pendingReply.current = null;
        setInputText('');
        setActionStatus('Reply sent.');
      } else {
        setActionError('Could not confirm the reply. Your draft is still here.');
      }
    } finally {
      actionsInFlight.current = false;
      setSending(false);
    }
  };

  const changeMode = async (next: 'human' | 'ai') => {
    if (actionsInFlight.current) return;
    actionsInFlight.current = true;
    setChangingMode(next);
    setActionStatus('');
    setActionError(null);
    try {
      const action = next === 'human' ? 'join' : 'leave';
      const revision = historyRevision.current;
      const response = await admin.request(`/api/admin/sessions/${id}/${action}`, { method: 'POST' }).catch(() => null);
      if (response?.status === 401) return;
      const current = liveSnapshot.current;
      if (response?.ok && current && revision === historyRevision.current) acceptSnapshot({ ...current, mode: next });
      const latest = response?.ok ? liveSnapshot.current : await fetchSession();
      if (latest?.mode === next) {
        setActionStatus(next === 'human' ? 'You can now reply to the guest.' : 'Handed back to AI.');
      } else {
        setActionError('Could not confirm the handoff. Check who is replying before trying again.');
      }
    } finally {
      actionsInFlight.current = false;
      setChangingMode(undefined);
    }
  };

  const summarize = async () => {
    if (summarizing) return;
    setSummarizing(true);
    setSummary(null);
    setActionError(null);
    try {
      const res = await admin.request(`/api/session/${id}/summary`);
      if (res.status === 401) return;
      if (!res.ok) throw new Error('Could not generate summary');
      const data = await res.json();
      setSummary(data.summary);
    } catch {
      setActionError('Could not generate a summary. Try again.');
    } finally {
      setSummarizing(false);
    }
  };

  async function endChat() {
    if (actionsInFlight.current) return;
    actionsInFlight.current = true;
    setChangingMode('end');
    setEndError('');
    setActionError('');
    try {
      const revision = historyRevision.current;
      const response = await admin.request(`/api/admin/sessions/${id}`, { method: 'PATCH' }).catch(() => null);
      if (response?.status === 401) return;
      const current = liveSnapshot.current;
      if (response?.ok && current && revision === historyRevision.current) acceptSnapshot({ ...current, mode: 'ended' });
      if (!response?.ok && (await fetchSession())?.mode !== 'ended') throw new Error();
      setConfirmEnd(false);
    } catch {
      setEndError('Could not end this conversation. Try again.');
    } finally {
      actionsInFlight.current = false;
      setChangingMode(undefined);
    }
  }

  const replyUnavailable = snapshotState === 'loading' ? 'Loading conversation…'
    : snapshotState === 'error' ? 'Retry loading to reply'
      : mode === 'requested' ? 'Accept the request to reply'
        : mode === 'ai' ? 'Take over to reply' : undefined;

  return (
    <main className="staff-thread">
      <header className="staff-thread-header" data-mode={snapshotState === 'ready' ? mode : undefined}>
        <div>
          <h1 ref={threadHeading} tabIndex={-1}>{session?.title || 'Conversation'}</h1>
          <p>{session ? staffGuestLabel(session, workspace?.repeatedGuestNames) : `Conversation #${id.slice(0, 8)}`}</p>
        </div>
        {snapshotState === 'ready' && (
          <div className="staff-thread-actions">
            <span className="staff-status" data-mode={mode} role="status">{staffModeLabel[mode]}</span>
            {messages.length > 0 && <PendingButton className="staff-button" disabled={updatingChat} onClick={summarize}
              pending={summarizing} pendingLabel="Summarizing…">Summarize conversation</PendingButton>}
            {mode !== 'ended' && (
              <PendingButton disabled={updatingChat}
                pending={changingMode === 'human' || (changingMode === 'ai' && mode !== 'requested')}
                pendingLabel={changingMode === 'ai' ? 'Returning to AI…' : 'Joining…'}
                className={`staff-button${mode === 'requested' ? ' staff-accept' : ''}`}
                onClick={() => changeMode(mode === 'human' ? 'ai' : 'human')}
              >
                {mode === 'human' ? 'Return to AI'
                  : mode === 'requested' ? 'Accept & join' : 'Take over chat'}
              </PendingButton>
            )}
            {mode !== 'ended' && <button type="button" className="staff-button" aria-haspopup="dialog" disabled={updatingChat}
              onClick={() => { setEndError(''); setConfirmEnd(true); }}>End chat</button>}
            {mode === 'requested' && <PendingButton className="staff-button" disabled={updatingChat} pending={changingMode === 'ai'}
              pendingLabel="Returning to AI…" onClick={() => changeMode('ai')}>Return to AI</PendingButton>}
          </div>
        )}
      </header>

      <div ref={historyRef} onScroll={onHistoryScroll} className="staff-thread-history">
        <div className="staff-thread-messages">
          {snapshotState === 'loading' && <p className="staff-inbox-state" role="status">Loading conversation…</p>}
          {snapshotState === 'error' && (
            <div className="staff-inbox-state" role="alert">
              <p>Could not refresh this conversation.</p>
              <PendingButton className="staff-button" onClick={retrySession} pending={retrying} pendingLabel="Retrying…">Retry</PendingButton>
            </div>
          )}
          {snapshotState === 'ready' && messages.length === 0 && <p className="staff-inbox-state">No messages yet.</p>}
          {messages.map((message, index) => <AdminMessageRow key={message.clientMessageId ?? `${message.timestamp}-${index}`} message={message} />)}

        </div>
      </div>

      {confirmEnd && <ConfirmationDialog title="Finish this conversation?"
        description={mode === 'ended' ? 'This conversation has already ended.' : 'You can still read the conversation until the session expires.'}
        cancelLabel="Keep chatting" confirmLabel="End chat" pendingLabel="Ending…" pending={changingMode === 'end'}
        confirmDisabled={mode === 'ended'} error={endError} fallbackFocus={threadHeading}
        onCancel={() => setConfirmEnd(false)} onConfirm={endChat} />}
      {summary !== null && <ConversationSummary summary={summary} onClose={() => setSummary(null)} />}

      {actionError && <p className="admin-action-error" role="alert">{actionError}</p>}
      <span role="status" className="sr-only">{actionStatus}</span>
      <ChatInput inputText={inputText} isLoading={updatingChat} disabledReason={replyUnavailable}
        sending={sending} mode={mode} placeholder={fieldExamples.staffReply}
        inputLabel="Reply as admin" textareaRef={textareaRef} onInputChange={handleReplyChange} onSend={sendMessage} />
    </main>
  );
}

const AdminMessageRow = memo(function AdminMessageRow({ message }: { message: SessionMessage }) {
  return <div className="staff-thread-row" data-role={message.role}>
    <div className="chat-message desk-message">
      <ChatMessageIdentity role={message.role} guestLabel="Guest" />
      {message.role === 'ai' ? <div className="md-body"><ReferenceMarkdown>{message.text}</ReferenceMarkdown></div> : message.text}
      <AnswerSources sources={message.sources} />
    </div>
  </div>;
});
