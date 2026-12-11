'use client';

import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnswerSources } from '@/app/chat/components/AnswerSources';
import { ChatActionGlyph } from '@/app/chat/components/ChatActionGlyph';
import { ChatActionIcon } from '@/app/chat/components/ChatActionIcon';
import { ChatHeader } from '@/app/chat/components/ChatHeader';
import { ChatInput } from '@/app/chat/components/ChatInput';
import { ChatModelSelector } from '@/app/chat/components/ChatModelSelector';
import { ChatMessageIdentity } from '@/app/chat/components/ChatMessageIdentity';
import { ChatMoreActions } from '@/app/chat/components/ChatMoreActions';
import { ChatTitle } from '@/app/chat/components/ChatTitle';
import { MessageList } from '@/app/chat/components/MessageList';
import type { ModelId } from '@/lib/gemini-models';
import { useMessageScroll, type MessageJump, type MessageScrollPositions } from '@/app/chat/components/use-message-scroll';
import { fieldExamples } from '@/app/components/field-examples';
import { ReferenceMarkdown } from '@/app/components/ReferenceMarkdown';
import { useToast } from '@/app/components/ToastProvider';
import { messageTooLong } from '@/lib/message-limits';
import type { SessionMode } from '@/lib/types';
import { isWorkspaceReplyRetryable, type WorkspaceConversationUpdate, type WorkspaceMessage, type WorkspaceModelState, type WorkspaceThread } from '@/lib/workspace/contracts';
import { WorkspaceRequestError, workspaceApi } from './client-api';
import { workspaceThreadCursor } from './student-thread';
import type { ChatAction, ChatState } from './workspace-chat-state';
import { WorkspaceFeedback } from './workspace-feedback';

const statusLabel: Record<SessionMode, string> = {
  ai: 'AI handling', requested: 'Waiting for staff', human: 'Staff handling', ended: 'Ended',
};

export function WorkspaceChat({ thread, staff, studentName, starterQuestions, programOfInterest, workspaceId, assistToken, requestWorkspaceKey, studentWorkspaceKey, readOnly, staffHref, state, update: updateState, onDraft, scrollPositions, messageJump, lock, onThread, onMode, openingChat, refreshFeedback }: {
  thread: WorkspaceThread; staff: boolean; studentName?: string; starterQuestions: readonly string[]; workspaceId?: string; assistToken?: string; readOnly: boolean;
  studentWorkspaceKey?: string; requestWorkspaceKey?: string;
  staffHref: string; state: ChatState; update: (change: Partial<ChatState>) => void; lock: Set<string>;
  onThread: (thread: WorkspaceThread) => void; onMode: (mode: WorkspaceConversationUpdate) => void;
  onDraft: (id: string, draft: string) => void;
  programOfInterest?: string;
  scrollPositions?: MessageScrollPositions;
  messageJump?: MessageJump;
  openingChat?: { error?: string; retry: () => void };
  refreshFeedback?: ReactNode;
}) {
  const showToast = useToast();
  const { conversation } = thread;
  const { outgoing, busy, error, retry } = state;
  const [draft, setDraft] = useState(state.draft);
  const lastDraft = useRef(state.draft);
  const id = conversation.id;
  const changeDraft = useCallback((value: string) => { lastDraft.current = value; setDraft(value); onDraft(id, value); }, [id, onDraft]);
  function update({ draft, ...changes }: Partial<ChatState>) {
    if (draft !== undefined) changeDraft(draft);
    updateState(changes);
  }
  const outgoingSaved = outgoing && thread.messages.some(message => message.clientMessageId === outgoing.clientMessageId);
  const messages = outgoing && !outgoingSaved ? [...thread.messages, outgoing] : thread.messages;
  const { mode } = conversation;
  const model = conversation.geminiModel ?? undefined;
  const summarizing = busy === 'summary';
  const hasMessages = thread.messages.some(message => message.kind !== 'summary');
  const lastTurn = thread.messages.findLast(message => message.kind !== 'summary');
  const lastVisibleTurn = outgoing && !outgoingSaved ? outgoing : lastTurn;
  const replyDeadline = Date.parse(lastTurn?.replyPendingUntil ?? '');
  const [elapsedReply, setElapsedReply] = useState(0);
  const replyNow = Math.max(Date.now(), elapsedReply);
  const awaitingReply = !staff && mode === 'ai' && lastTurn?.role === 'guest' && lastTurn.replyRevision === conversation.revision
    && replyDeadline > replyNow;
  useEffect(() => {
    if (!awaitingReply) return;
    const timer = setTimeout(() => setElapsedReply(Date.now()), Math.max(0, replyDeadline - Date.now()));
    return () => clearTimeout(timer);
  }, [awaitingReply, replyDeadline]);
  const sending = busy === 'message' && !outgoing;
  const thinking = awaitingReply || (mode === 'ai' && lastVisibleTurn?.role === 'guest' && (busy === 'retry-reply'
    || (busy === 'message' && outgoing && lastVisibleTurn.clientMessageId === outgoing.clientMessageId)));
  const canRetryReply = !staff && !readOnly && mode === 'ai' && lastTurn?.role === 'guest'
    && conversation.revision !== undefined && !thinking && busy !== 'message'
    && isWorkspaceReplyRetryable(lastTurn, conversation.revision, replyNow);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const fillPrompt = useCallback((prompt: string) => {
    const current = draftRef.current?.value;
    if (!current?.trim()) changeDraft(prompt);
    draftRef.current?.focus();
  }, [changeDraft]);
  const { historyRef, onHistoryScroll, followLatest } = useMessageScroll(id, messages, thinking ? 'thinking' : busy, scrollPositions, messageJump);
  const canReply = !readOnly && (staff ? mode === 'human' : mode !== 'ended');
  const requestScope = { workspaceId, assistToken, studentWorkspaceKey, workspaceKey: requestWorkspaceKey };
  const loadGeminiModels = useCallback(async (signal: AbortSignal) => {
    const state = await workspaceApi<WorkspaceModelState>('/model', {
      workspaceId, assistToken, studentWorkspaceKey, workspaceKey: requestWorkspaceKey, signal,
    });
    return state.models;
  }, [workspaceId, assistToken, studentWorkspaceKey, requestWorkspaceKey]);
  const compact = staff || Boolean(studentWorkspaceKey);
  const after = compact ? workspaceThreadCursor(thread) : undefined;
  const changes = compact ? { response: 'changes', after } : {};
  const threadPath = `/conversations/${id}${after ? `?after=${after}` : ''}`;

  async function changeMode(action: ChatAction) {
    if (lock.has(id) || readOnly) return;
    lock.add(id);
    update({ busy: action, error: '' });
    try {
      const { conversation } = await workspaceApi<{ conversation: WorkspaceConversationUpdate }>(`/conversations/${id}`, {
        ...requestScope, method: 'POST', body: { action, response: 'metadata' },
      });
      onMode(conversation);
    } catch (failure) {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, requestScope).catch(() => null);
      if (latest) onThread(latest);
      const alreadyChanged = (action === 'end' && latest?.conversation.mode === 'ended')
        || (action === 'resume' && latest && latest.conversation.mode !== 'ended')
        || (action === 'request' && latest?.conversation.mode === 'requested')
        || (action === 'leave' && latest?.conversation.mode === 'ai')
        || (action === 'join' && latest?.conversation.mode === 'human');
      if (!alreadyChanged) showToast(failure instanceof Error ? failure.message : 'Couldn’t confirm the chat change.', 'error');
    } finally {
      lock.delete(id);
      update({ busy: undefined });
    }
  }

  async function send() {
    const text = draft.trim();
    if (openingChat || !text || lock.has(id) || !canReply || thinking || messageTooLong(text)) return;
    lock.add(id);
    update({ busy: 'message', error: '' });
    followLatest();
    const retryTurn = retry?.text === text ? retry : undefined;
    const requestId = retryTurn?.requestId ?? crypto.randomUUID();

    try {
      if (retryTurn && !compact) {
        const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, requestScope).catch(() => null);
        if (!latest) {
          update({ error: 'Couldn’t check if your message was saved.' });
          return;
        }
        onThread(latest);
        if (latest.messages.some(message => message.clientMessageId === requestId)) {
          update({ retry: undefined, draft: '', outgoing: undefined });
          showToast('Message already saved.');
          return;
        }
      }

      update({ retry: { requestId, text }, draft: '', outgoing: {
        id: requestId, clientMessageId: requestId, role: staff ? 'admin' : 'guest',
        text, timestamp: new Date().toISOString(),
      } });
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, {
        ...requestScope, method: 'POST', body: { action: 'message', role: staff ? 'admin' : 'guest', requestId, text, ...changes },
      });
      onThread(latest);
      update({ retry: undefined, outgoing: undefined });
    } catch (failure) {
      const rejected = failure instanceof WorkspaceRequestError && failure.status < 500 && !failure.messageSaved;
      const latest = rejected ? null : await workspaceApi<WorkspaceThread>(threadPath, requestScope).catch(() => null);
      const saved = latest?.messages.some(message => message.clientMessageId === requestId)
        || (failure instanceof WorkspaceRequestError && failure.messageSaved);
      if (latest) onThread(latest);
      if (saved) {
        if (staff) showToast('Message saved.');
        update({
          retry: undefined,
          ...(latest ? { outgoing: undefined } : {}),
          error: staff ? '' : failure instanceof WorkspaceRequestError ? failure.message : 'Message saved. Connection lost before the reply.',
        });
      } else {
        update({
          outgoing: undefined,
          draft: lastDraft.current || text,
          retry: rejected ? undefined : { requestId, text },
          error: latest || rejected
            ? failure instanceof WorkspaceRequestError ? failure.message : 'Couldn’t send your message. Your draft is back.'
            : 'Couldn’t confirm the send. Select Send again to check.',
        });
      }
    } finally {
      lock.delete(id);
      update({ busy: undefined });
    }
  }

  async function summarize() {
    if (lock.has(id) || readOnly || !hasMessages || thinking) return;
    lock.add(id);
    update({ busy: 'summary', error: '' });
    followLatest();
    try {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, {
        ...requestScope, method: 'POST', body: { action: 'summarize', ...changes },
      });
      onThread(latest);
    } catch (failure) {
      const latest = compact && await workspaceApi<WorkspaceThread>(threadPath, requestScope).catch(() => null);
      if (latest) onThread(latest);
      if (!latest || latest.messages.at(-1)?.kind !== 'summary') {
        showToast(failure instanceof Error ? failure.message : 'Couldn’t save the chat summary.', 'error');
      }
    } finally {
      lock.delete(id);
      update({ busy: undefined });
    }
  }

  async function retryReply() {
    if (!canRetryReply || lock.has(id) || !lastTurn) return;
    lock.add(id);
    update({ busy: 'retry-reply', error: '' });
    followLatest();
    try {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, {
        ...requestScope, method: 'POST',
        body: { action: 'retry-reply', messageId: lastTurn.id, revision: conversation.revision, ...changes },
      });
      onThread(latest);
    } catch (failure) {
      const latest = await workspaceApi<WorkspaceThread>(threadPath, requestScope).catch(() => null);
      if (latest) onThread(latest);
      const last = latest?.messages.findLast(message => message.kind !== 'summary');
      if (!last || last.id === lastTurn.id) {
        update({ error: failure instanceof Error ? failure.message : 'Couldn’t retry the AI answer.' });
      }
    } finally {
      lock.delete(id);
      update({ busy: undefined });
    }
  }

  async function saveModel(next?: ModelId) {
    if (lock.has(id) || readOnly || next === model) return;
    const requestedModel = next ?? null;
    const confirmation = next ? `Gemini model set to ${next}.` : 'Gemini model restored to the workspace default.';
    lock.add(id);
    update({ busy: 'model', error: '' });
    try {
      const latest = await workspaceApi<{ conversation: WorkspaceConversationUpdate }>(`/conversations/${id}`, {
        ...requestScope, method: 'POST', body: { action: 'model', model: requestedModel, response: 'metadata' },
      }).catch(() => workspaceApi<WorkspaceThread>(`/conversations/${id}`, requestScope).catch(() => null));
      if (latest) {
        if ('messages' in latest) onThread(latest);
        else onMode(latest.conversation);
      }
      if (latest?.conversation.geminiModel === requestedModel) showToast(confirmation);
      else showToast('Couldn’t save the Gemini model.', 'error');
    } finally {
      lock.delete(id);
      update({ busy: undefined });
    }
  }

  const replyError = error || (canRetryReply ? lastTurn?.replyError : undefined);
  const replyFeedback = replyError?.replace(/^Your question was saved\. /, '')
    .replace(/ (?:Retry the answer or (?:ask for|request) staff|Wait a moment or request staff)\.$/, '');
  const recovery = openingChat?.error
    ? <WorkspaceFeedback message={openingChat.error}>
      <button type="button" className="workspace-button" onClick={openingChat.retry}>Retry opening chat</button>
    </WorkspaceFeedback>
    : <WorkspaceFeedback message={replyFeedback}>
      {canRetryReply && <button type="button" className="workspace-button" disabled={busy !== undefined}
        onClick={() => void retryReply()}>Retry AI answer</button>}
    </WorkspaceFeedback>;

  if (!staff) return <>
    <ChatHeader title={conversation.title} mode={mode} hasMessages={hasMessages} busy={busy !== undefined}
      summarizing={summarizing} summaryDisabled={Boolean(thinking)} ending={busy === 'end'} resuming={busy === 'resume'} onSummarize={summarize}
      handoff={busy === 'request' ? 'request' : busy === 'leave' ? 'return' : undefined}
      onRequestHuman={() => void changeMode('request')} onSwitchToAI={() => void changeMode('leave')}
      onEnd={() => void changeMode('end')} onResume={() => void changeMode('resume')} />
    <MessageList messages={messages} mode={mode} pendingStatus={thinking ? 'thinking' : null}
      historyRef={historyRef} onHistoryScroll={onHistoryScroll} staffHref={staffHref} starterQuestions={starterQuestions}
      onPrompt={draft.trim() ? undefined : fillPrompt} programOfInterest={programOfInterest} />
    <ChatInput inputText={draft} isLoading={busy !== undefined} allowDraftWhileLoading={busy !== 'message'} sending={openingChat ? !openingChat.error : sending}
      sendDisabled={Boolean(openingChat || thinking)} pendingLabel={openingChat ? 'Opening chat…' : undefined} mode={mode} textareaRef={draftRef}
      feedback={<>{refreshFeedback}{recovery}</>}
      modelSelector={<ChatModelSelector selectedModel={model} defaultModelLabel="Workspace default" loadModels={loadGeminiModels}
        disabled={Boolean(openingChat) || busy !== undefined} saving={busy === 'model'} onSelect={saveModel} />}
      onInputChange={changeDraft} onSend={send} />
  </>;

  const replyUnavailable = readOnly ? 'Assist as staff to reply'
    : mode === 'requested' ? 'Accept the request to reply' : undefined;
  const actionsDisabled = readOnly || busy !== undefined;

  return (
    <section className="workspace-thread" aria-labelledby="workspace-thread-title"
      aria-describedby={studentName ? 'workspace-thread-student' : undefined}>
      <header className="desk-chat-header">
        <div className="desk-chat-heading">
          <div className="workspace-thread-heading">
            <ChatTitle id="workspace-thread-title" heading="h2" title={conversation.title} />
            {studentName && <span id="workspace-thread-student" className="workspace-thread-student">
              <span aria-hidden="true">— </span><bdi>{studentName}</bdi>
            </span>}
          </div>
          <span className="staff-status" data-mode={mode} role="status">{statusLabel[mode]}</span>
        </div>
        <div className="chat-toolbar" role="group" aria-label="Chat actions">
          {(mode === 'ai' || mode === 'requested') && <ChatActionIcon disabled={actionsDisabled}
            pending={busy === 'join'} label={busy === 'join' ? 'Joining…' : mode === 'requested' ? 'Accept & join' : 'Take over chat'}
            onClick={() => void changeMode('join')}>
            <ChatActionGlyph action="staff" />
          </ChatActionIcon>}
          {(mode === 'requested' || mode === 'human') && <ChatActionIcon disabled={actionsDisabled}
            pending={busy === 'leave'} label={busy === 'leave' ? 'Returning to AI…' : 'Return to AI'}
            onClick={() => void changeMode('leave')}>
            <ChatActionGlyph action="return" />
          </ChatActionIcon>}
          {mode === 'ended' && <ChatActionIcon disabled={actionsDisabled} pending={busy === 'resume'}
            label={busy === 'resume' ? 'Resuming…' : 'Resume chat'} onClick={() => void changeMode('resume')}>
            <ChatActionGlyph action="resume" />
          </ChatActionIcon>}
          {hasMessages && <ChatActionIcon disabled={actionsDisabled} pending={summarizing} onClick={summarize}
            label={summarizing ? 'Summarizing…' : 'Summarize chat'}>
            <ChatActionGlyph action="summary" />
          </ChatActionIcon>}
          {mode !== 'ended' && <ChatMoreActions key={String(readOnly)} disabled={actionsDisabled} ending={busy === 'end'}
            onEnd={() => void changeMode('end')} />}
        </div>
      </header>
        <div ref={historyRef} onScroll={onHistoryScroll} className="workspace-history" role="region" aria-label="Messages" tabIndex={0}>
        {!messages.length && <p className="workspace-thread-empty">Student messages will appear here.</p>}
        {messages.map(message => <StaffMessageRow key={message.id} message={message} studentName={studentName} />)}
      </div>
      <ChatInput inputText={draft} isLoading={busy !== undefined} sending={sending} inputDisabled={!canReply} disabledReason={replyUnavailable}
        mode={mode} placeholder={fieldExamples.staffReply} inputLabel="Staff reply" textareaRef={draftRef}
        feedback={<>{refreshFeedback}<WorkspaceFeedback message={error} /></>}
        onInputChange={changeDraft} onSend={send} />
    </section>
  );
}


const StaffMessageRow = memo(function StaffMessageRow({ message, studentName }: {
  message: WorkspaceMessage; studentName?: string;
}) {
  return <article className={message.kind === 'summary' ? 'desk-saved-summary' : 'workspace-message'}
    data-role={message.kind ?? message.role} data-message-id={message.id} tabIndex={-1}>
    {message.kind === 'summary' ? <div className="desk-message-role">Chat summary</div>
      : <ChatMessageIdentity role={message.role} staffView studentName={studentName} />}
    {message.role === 'ai'
      ? <div className="md-body"><ReferenceMarkdown>{message.text}</ReferenceMarkdown></div>
      : <p className="workspace-message-body">{message.text}</p>}
    <AnswerSources sources={message.sources} />
  </article>;
});
