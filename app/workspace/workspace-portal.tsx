'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AnswerSources } from '@/app/chat/components/AnswerSources';
import { ChatHeader } from '@/app/chat/components/ChatHeader';
import { ChatInput } from '@/app/chat/components/ChatInput';
import { ChatModelSelector } from '@/app/chat/components/ChatModelSelector';
import { ChatSidebar } from '@/app/chat/components/ChatSidebar';
import { ChatMessageIdentity } from '@/app/chat/components/ChatMessageIdentity';
import { ConversationEndAction } from '@/app/chat/components/ConversationEndAction';
import { MessageList } from '@/app/chat/components/MessageList';
import { isModel, type ModelId } from '@/app/chat/constants';
import { DeskMetricsCards, type DeskMetrics } from '@/app/components/DeskMetrics';
import { DeskNavigation } from '@/app/components/DeskNavigation';
import { DeskShell } from '@/app/components/DeskShell';
import { DeskSectionMenu } from '@/app/components/DeskSectionMenu';
import { MessageLengthHint } from '@/app/components/MessageLengthHint';
import { PendingButton } from '@/app/components/PendingButton';
import { useToast } from '@/app/components/ToastProvider';
import { ReferenceMarkdown } from '@/app/components/ReferenceMarkdown';
import { RouteLoading } from '@/app/components/RouteLoading';
import { WorkspaceSwitcher } from '@/app/admin/workspace-switcher';
import { useMessageScroll } from '@/app/chat/components/use-message-scroll';
import { messageTooLong } from '@/lib/message-limits';
import type { SessionMode } from '@/lib/types';
import { useEventSource } from '@/lib/use-event-source';
import { UUID_RE } from '@/lib/uuid';
import type { WorkspaceConversation, WorkspaceData, WorkspaceMessage, WorkspaceModeUpdate, WorkspaceThread } from '@/lib/workspace/contracts';
import { WorkspaceRequestError, workspaceApi, workspaceUrl } from './client-api';
import { WorkspaceLeads } from './workspace-leads';
import { WorkspaceStudentProfile } from './workspace-student-profile';
import { WorkspaceProfile } from './workspace-profile';
import { WorkspaceLifetime } from './workspace-lifetime';
import { WorkspaceSources } from './workspace-sources';
import { WorkspaceSettings } from './workspace-settings';

const statusLabel: Record<SessionMode, string> = {
  ai: 'AI handling', requested: 'Waiting for staff', human: 'Staff handling', ended: 'Ended',
};
const sections = [
  ['dashboard', 'Dashboard'], ['chats', 'Chats'], ['students', 'Students'],
  ['sources', 'Sources'], ['settings', 'Settings'],
] as const;

type ChatAction = 'request' | 'join' | 'leave' | 'end' | 'resume';
type ChatState = {
  draft: string;
  outgoing?: WorkspaceMessage;
  retry?: { requestId: string; text: string };
  busy?: 'message' | 'summary' | 'model' | ChatAction;
  error: string;
};
const emptyChatState: ChatState = { draft: '', error: '' };

function isOlderSnapshot(incoming: WorkspaceConversation, current: WorkspaceConversation) {
  const revisionDelta = (incoming.revision ?? 0) - (current.revision ?? 0);
  return revisionDelta < 0 || (revisionDelta === 0 && (
    (incoming.messageCount ?? 0) < (current.messageCount ?? 0) ||
    Date.parse(incoming.updatedAt) < Date.parse(current.updatedAt)
  ));
}

function WorkspaceChat({ thread, staff, workspaceId, assistToken, readOnly, staffHref, state, update, lock, onThread, onMode }: {
  thread: WorkspaceThread; staff: boolean; workspaceId?: string; assistToken?: string; readOnly: boolean;
  staffHref: string; state: ChatState; update: (change: Partial<ChatState>) => void; lock: Set<string>;
  onThread: (thread: WorkspaceThread) => void; onMode: (mode: WorkspaceModeUpdate) => void;
}) {
  const showToast = useToast();
  const { conversation } = thread;
  const { outgoing, draft, busy, error, retry } = state;
  const messages = outgoing && !thread.messages.some(message => message.clientMessageId === outgoing.clientMessageId)
    ? [...thread.messages, outgoing] : thread.messages;
  const { id, mode } = conversation;
  const model = isModel(conversation.geminiModel) ? conversation.geminiModel : undefined;
  const summarizing = busy === 'summary';
  const hasMessages = thread.messages.some(message => message.kind !== 'summary');
  const [composing, setComposing] = useState(false);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
  const { historyRef, onHistoryScroll, followLatest } = useMessageScroll(id, messages, busy);
  const canReply = !readOnly && (staff ? mode === 'human' : mode !== 'ended');

  async function changeMode(action: ChatAction) {
    if (lock.has(id) || readOnly) return;
    lock.add(id);
    update({ busy: action, error: '' });
    try {
      if (action === 'end' || action === 'resume') {
        const { conversation } = await workspaceApi<{ conversation: WorkspaceModeUpdate }>(`/conversations/${id}`, {
          workspaceId, assistToken, method: 'POST', body: { action },
        });
        onMode(conversation);
      } else {
        const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, { workspaceId, assistToken, method: 'POST', body: { action } });
        onThread(latest);
      }
    } catch (failure) {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, { workspaceId }).catch(() => null);
      if (latest) onThread(latest);
      const alreadyChanged = (action === 'end' && latest?.conversation.mode === 'ended')
        || (action === 'resume' && latest && latest.conversation.mode !== 'ended');
      if (!alreadyChanged) update({ error: failure instanceof Error ? failure.message : 'Could not confirm the change. Try again.' });
    } finally {
      lock.delete(id);
      update({ busy: undefined });
    }
  }

  async function send() {
    const text = draft.trim();
    if (!text || lock.has(id) || !canReply || messageTooLong(text)) return;
    lock.add(id);
    update({ busy: 'message', error: '' });
    followLatest();
    const retryTurn = retry?.text === text ? retry : undefined;
    const requestId = retryTurn?.requestId ?? crypto.randomUUID();

    try {
      if (retryTurn) {
        const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, { workspaceId }).catch(() => null);
        if (!latest) {
          update({ error: 'Could not check whether your message was saved. Try again to check its status.' });
          return;
        }
        onThread(latest);
        if (latest.messages.some(message => message.clientMessageId === requestId)) {
          update({ retry: undefined, draft: '', outgoing: undefined, error: 'Your message was already saved.' });
          return;
        }
      }

      update({ retry: { requestId, text }, draft: '', outgoing: {
        id: requestId, clientMessageId: requestId, role: staff ? 'admin' : 'guest',
        text, timestamp: new Date().toISOString(),
      } });
      if (draftRef.current) draftRef.current.style.height = 'auto';
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, {
        workspaceId, assistToken, method: 'POST', body: { action: 'message', role: staff ? 'admin' : 'guest', requestId, text },
      });
      onThread(latest);
      update({ retry: undefined, outgoing: undefined });
    } catch (failure) {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, { workspaceId }).catch(() => null);
      const saved = latest?.messages.some(message => message.clientMessageId === requestId)
        || (failure instanceof WorkspaceRequestError && failure.messageSaved);
      if (latest) onThread(latest);
      if (saved) {
        update({
          retry: undefined,
          ...(latest ? { outgoing: undefined } : {}),
          error: failure instanceof WorkspaceRequestError ? failure.message : 'Your message was saved. The connection was interrupted while receiving the reply.',
        });
      } else {
        const rejected = failure instanceof WorkspaceRequestError && failure.status < 500;
        update({
          outgoing: undefined,
          draft: text,
          retry: rejected ? undefined : { requestId, text },
          error: latest || rejected
            ? failure instanceof WorkspaceRequestError ? failure.message : 'Could not send your message. Your draft is restored.'
            : 'Could not confirm whether your message was saved. Your draft is restored. Try again to check before sending.',
        });
      }
    } finally {
      lock.delete(id);
      update({ busy: undefined });
    }
  }

  async function summarize() {
    if (lock.has(id) || readOnly || !hasMessages) return;
    lock.add(id);
    update({ busy: 'summary', error: '' });
    followLatest();
    try {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, {
        workspaceId, assistToken, method: 'POST', body: { action: 'summarize' },
      });
      onThread(latest);
    } catch (failure) {
      update({ error: failure instanceof Error ? failure.message : 'Could not save a summary.' });
    } finally {
      lock.delete(id);
      update({ busy: undefined });
    }
  }

  async function saveModel(next?: ModelId) {
    if (lock.has(id) || readOnly || next === model) return;
    const requestedModel = next ?? null;
    const confirmation = next ? 'Chat model saved.' : 'Workspace default restored.';
    lock.add(id);
    update({ busy: 'model', error: '' });
    try {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, {
        workspaceId, assistToken, method: 'POST', body: { action: 'model', model: requestedModel },
      });
      onThread(latest);
      if (latest.conversation.geminiModel === requestedModel) showToast(confirmation);
    } catch {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, { workspaceId }).catch(() => null);
      if (latest) onThread(latest);
      if (!latest || latest.conversation.geminiModel !== requestedModel) {
        update({ error: 'Could not save the chat model. Try again.' });
      } else {
        showToast(confirmation);
      }
    } finally {
      lock.delete(id);
      update({ busy: undefined });
    }
  }

  if (!staff) return <>
    <ChatHeader title={conversation.title} mode={mode} hasMessages={hasMessages} busy={busy !== undefined}
      summarizing={summarizing} ending={busy === 'end'} resuming={busy === 'resume'} onSummarize={summarize}
      handoff={busy === 'request' ? 'request' : busy === 'leave' ? 'return' : undefined}
      modelSelector={<ChatModelSelector selectedModel={model} defaultModelLabel="Workspace default"
        disabled={busy !== undefined} saving={busy === 'model'} onSelect={saveModel} />}
      onRequestHuman={() => void changeMode('request')} onSwitchToAI={() => void changeMode('leave')}
      onEnd={() => void changeMode('end')} onResume={() => void changeMode('resume')} />
    <MessageList messages={messages} mode={mode} pendingStatus={busy === 'message' && mode === 'ai' ? 'thinking' : null}
      historyRef={historyRef} onHistoryScroll={onHistoryScroll} staffHref={staffHref}
      onPrompt={draft ? undefined : (prompt) => { update({ draft: prompt }); draftRef.current?.focus(); }} />
    {error && <p className="workspace-error" role="alert">{error}</p>}
    <ChatInput inputText={draft} isLoading={busy !== undefined} sending={busy === 'message'} mode={mode} textareaRef={draftRef}
      onInputChange={draft => update({ draft })} onSend={send} />
  </>;

  return (
    <section className="workspace-card workspace-thread" aria-labelledby="workspace-thread-title">
      <header className="workspace-heading-row">
        <div>
          <h2 id="workspace-thread-title">{conversation.title}</h2>
          <span className="workspace-mode" data-mode={mode} role="status">{statusLabel[mode]}</span>
        </div>
        <div className="workspace-actions" aria-label="Conversation actions">
          {hasMessages && !readOnly && <PendingButton className="workspace-button" disabled={busy !== undefined}
            pending={summarizing} pendingLabel="Summarizing…" onClick={summarize}>Summary</PendingButton>}
          {!readOnly && mode !== 'ended' && <>
            <PendingButton className="workspace-button" disabled={busy !== undefined}
              pending={busy === 'join' || (busy === 'leave' && mode !== 'requested')}
              pendingLabel={busy === 'leave' ? 'Returning to AI…' : 'Joining…'} onClick={() => changeMode(mode === 'human' ? 'leave' : 'join')}>
              {mode === 'human' ? 'Return to AI' : mode === 'requested' ? 'Accept & join' : 'Take over chat'}
            </PendingButton>
            {mode === 'requested' && <PendingButton className="workspace-button" disabled={busy !== undefined}
              pending={busy === 'leave'} pendingLabel="Returning to AI…" onClick={() => changeMode('leave')}>Return to AI</PendingButton>}
            <ConversationEndAction disabled={busy !== undefined} ending={busy === 'end'} onEnd={() => void changeMode('end')} />
          </>}
          {!readOnly && mode === 'ended' && <PendingButton className="workspace-button" disabled={busy !== undefined}
            pending={busy === 'resume'} pendingLabel="Resuming…" onClick={() => void changeMode('resume')}>Resume chat</PendingButton>}
        </div>
      </header>
        <div ref={historyRef} onScroll={onHistoryScroll} className="workspace-history" role="region" aria-label="Messages" tabIndex={0}>
        {!messages.length && <p className="workspace-thread-empty">Student messages will appear here.</p>}
        {messages.map((message) => (
          <article key={message.id} className="workspace-message" data-role={message.kind ?? message.role}>
            {message.kind === 'summary' ? <div className="desk-message-role">Conversation summary</div>
              : <ChatMessageIdentity role={message.role} staffView />}
            {message.role === 'ai'
              ? <div className="md-body"><ReferenceMarkdown>{message.text}</ReferenceMarkdown></div>
              : <p className="workspace-message-body">{message.text}</p>}
            <AnswerSources sources={message.sources} />
          </article>
        ))}
      </div>
      {error && <p className="workspace-error" role="alert">{error}</p>}
      {canReply && (
        <form onSubmit={(event) => { event.preventDefault(); void send(); }} className="workspace-composer">
          <div className="workspace-input-row">
            <textarea ref={draftRef} aria-label={staff ? 'Staff reply' : 'Question'} aria-describedby={hintId}
              rows={2} placeholder={staff ? 'Reply as staff…' : 'Ask about your sources…'} disabled={busy !== undefined}
              value={draft} onChange={(event) => update({ draft: event.target.value })}
              onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send();
                }
              }} />
            <PendingButton type="submit" className="desk-primary" disabled={busy !== undefined || !draft.trim() || messageTooLong(draft)}
              pending={busy === 'message'} pendingLabel="Sending…">Send</PendingButton>
          </div>
          <MessageLengthHint id={hintId} value={draft} composing={composing} />
        </form>
      )}
    </section>
  );
}

export function WorkspacePortal({ staff = false, workspaceId }: { staff?: boolean; workspaceId?: string }) {
  staff ||= Boolean(workspaceId);
  const showToast = useToast();
  const params = useSearchParams();
  const chatParam = params.get('chat');
  const section = staff ? sections.find(([id]) => id === params.get('view'))?.[0] ?? (chatParam ? 'chats' : 'dashboard')
    : params.get('view') === 'profile' ? 'profile' : 'chats';
  const router = useRouter();
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [defaultChat, setDefaultChat] = useState<string | null>(null);
  const selected = chatParam && UUID_RE.test(chatParam) ? chatParam : defaultChat;
  const [threads, setThreads] = useState<Record<string, WorkspaceThread>>({});
  const [chatStates, setChatStates] = useState<Record<string, ChatState>>({});
  const chatLocks = useRef(new Set<string>());
  const thread = selected ? threads[selected] : undefined;
  const [metrics, setMetrics] = useState<DeskMetrics | null>(null);
  const [metricsError, setMetricsError] = useState(false);
  const [error, setError] = useState('');
  const [threadError, setThreadError] = useState('');
  const [creating, setCreating] = useState<'new' | 'copy'>();
  const [importedChat, setImportedChat] = useState<{ id: string; copied: boolean }>();
  const [refreshAction, setRefreshAction] = useState<'dashboard' | 'workspace' | 'thread'>();
  const newChatLock = useRef(false);
  const [assist, setAssist] = useState<{ expiresAt: number; token: string }>();
  const assistUntil = assist?.expiresAt;
  const assistToken = assist?.token;
  const [assisting, setAssisting] = useState(false);
  const [connection, setConnection] = useState<'live' | 'reconnecting' | 'connecting'>('connecting');
  const dataRequest = useRef<AbortController | null>(null);
  const threadRequest = useRef<AbortController | null>(null);
  const readOnly = Boolean(workspaceId && !assistUntil);

  const loadData = useCallback(async () => {
    dataRequest.current?.abort();
    const controller = new AbortController();
    dataRequest.current = controller;
    try {
      const latest = await workspaceApi<WorkspaceData>('', { workspaceId, signal: controller.signal });
      if (controller.signal.aborted) return;
      setData(latest);
      setError('');
      setDefaultChat((id) => id ?? latest.conversations[0]?.id ?? null);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (workspaceId && error instanceof WorkspaceRequestError && error.status === 404) router.replace('/admin');
      else if (!workspaceId && error instanceof WorkspaceRequestError && error.status === 401) router.replace('/workspace/start?expired=1');
      else setError('Could not refresh your workspace.');
    }
  }, [router, workspaceId]);

  const acceptThread = useCallback((latest: WorkspaceThread) => {
    const id = latest.conversation.id;
    setThreads(current => {
      if (current[id] && isOlderSnapshot(latest.conversation, current[id].conversation)) return current;
      return { ...current, [id]: latest };
    });
    setData(current => current ? { ...current, conversations: current.conversations.map(conversation =>
      conversation.id === id && !isOlderSnapshot(latest.conversation, conversation) ? { ...conversation, ...latest.conversation } : conversation) } : current);
  }, []);

  function acceptMode(mode: WorkspaceModeUpdate) {
    setThreads(current => {
      const thread = current[mode.id];
      if (!thread || isOlderSnapshot({ ...thread.conversation, ...mode }, thread.conversation)) return current;
      return { ...current, [mode.id]: { ...thread, conversation: { ...thread.conversation, ...mode } } };
    });
    setData(current => current ? { ...current, conversations: current.conversations.map(conversation =>
      conversation.id === mode.id && !isOlderSnapshot({ ...conversation, ...mode }, conversation) ? { ...conversation, ...mode } : conversation) } : current);
  }

  const loadThread = useCallback(async () => {
    if (!selected || section !== 'chats') return;
    threadRequest.current?.abort();
    const controller = new AbortController();
    threadRequest.current = controller;
    try {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${selected}`, { workspaceId, signal: controller.signal });
      if (controller.signal.aborted) return;
      acceptThread(latest);
      setThreadError('');
    } catch (error) {
      if (!controller.signal.aborted) setThreadError(error instanceof Error ? error.message : 'Could not load the conversation.');
    }
  }, [selected, section, workspaceId, acceptThread]);

  const loadMetrics = useCallback((signal?: AbortSignal) => {
    if (section !== 'dashboard') return Promise.resolve();
    return workspaceApi<DeskMetrics>('/metrics', { workspaceId, signal })
      .then((result) => { if (!signal?.aborted) { setMetrics(result); setMetricsError(false); } })
      .catch(() => { if (!signal?.aborted) setMetricsError(true); });
  }, [section, workspaceId]);

  useEffect(() => {
    void loadData();
    return () => dataRequest.current?.abort();
  }, [loadData]);

  useEffect(() => {
    setThreadError('');
    void loadThread();
    return () => threadRequest.current?.abort();
  }, [loadThread]);

  useEffect(() => {
    if (!importedChat || section !== 'chats' || selected !== importedChat.id || thread?.conversation.id !== importedChat.id || threadError) return;
    setImportedChat(undefined);
    showToast(importedChat.copied ? 'Guest chat copied to your workspace.' : 'Opened the existing guest chat copy.');
  }, [importedChat, section, selected, thread, threadError, showToast]);

  useEffect(() => {
    const request = new AbortController();
    void loadMetrics(request.signal);
    return () => request.abort();
  }, [loadMetrics]);

  const refresh = useCallback(async () => {
    await Promise.all([loadData(), loadThread(), loadMetrics()]);
  }, [loadData, loadThread, loadMetrics]);

  async function refreshFromButton(action: NonNullable<typeof refreshAction>) {
    if (refreshAction) return;
    setRefreshAction(action);
    try {
      await (action === 'thread' ? loadThread() : refresh());
    } finally {
      setRefreshAction(undefined);
    }
  }

  useEventSource(data?.profile.displayName ? workspaceUrl('/stream', workspaceId) : null, refresh, refresh, true, setConnection);

  useEffect(() => {
    if (connection !== 'reconnecting') return;
    const interval = setInterval(() => { if (!document.hidden) void refresh(); }, 8000);
    return () => clearInterval(interval);
  }, [connection, refresh]);

  useEffect(() => {
    if (!workspaceId || !data) return;
    const timer = setTimeout(() => void loadData(), Math.max(100, Date.parse(data.lifetime.expiresAt) - Date.now() + 100));
    return () => clearTimeout(timer);
  }, [workspaceId, data, loadData]);

  useEffect(() => {
    if (!assistUntil) return;
    const timer = setTimeout(() => setAssist(undefined), Math.max(0, assistUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [assistUntil]);

  async function toggleAssist() {
    if (assisting || !workspaceId) return;
    setAssisting(true);
    setError('');
    try {
      const resp = await fetch(`/api/admin/workspace-assist?workspace=${encodeURIComponent(workspaceId)}`, { method: assistUntil ? 'DELETE' : 'POST' });
      const payload = await resp.json();
      if (!resp.ok) throw new Error(payload.error);
      setAssist(payload.token ? payload : undefined);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not change support access.');
    } finally { setAssisting(false); }
  }

  function href(view: string, id = selected, asStaff = staff) {
    const path = workspaceId ? '/admin/workspaces' : asStaff ? '/workspace/staff' : '/workspace';
    const search = new URLSearchParams({ view });
    if (workspaceId) search.set('workspace', workspaceId);
    if (id) search.set('chat', id);
    return `${path}?${search}`;
  }

  function chooseConversation(id: string) {
    window.history.replaceState(null, '', href('chats', id));
  }


  async function newConversation(fromGuest = false) {
    if (newChatLock.current) return;
    const empty = !fromGuest && data?.conversations.find(conversation =>
      conversation.mode !== 'ended' && conversation.messageCount === 0 && !chatLocks.current.has(conversation.id));
    if (empty) {
      acceptThread({ conversation: empty, messages: [] });
      setThreadError('');
      chooseConversation(empty.id);
      return;
    }
    newChatLock.current = true;
    setCreating(fromGuest ? 'copy' : 'new');
    setError('');
    try {
      const result = await workspaceApi<{ id: string; conversation?: WorkspaceConversation; copied?: boolean }>('/conversations', {
        method: 'POST', body: { fromGuest },
      });
      if (result.conversation) {
        const conversation = result.conversation;
        setData(current => current ? { ...current, conversations: [
          conversation, ...current.conversations.filter(item => item.id !== conversation.id),
        ] } : current);
        acceptThread({ conversation, messages: [] });
        setThreadError('');
      }
      chooseConversation(result.id);
      if (fromGuest) {
        setImportedChat({ id: result.id, copied: result.copied !== false });
        void loadData();
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not open a conversation.');
    } finally {
      newChatLock.current = false;
      setCreating(undefined);
    }
  }

  const staffHref = href('chats', selected, true);
  const studentHref = href('chats', selected, false);
  const hasData = Boolean(data?.profile.displayName);
  const sessions = (data?.conversations ?? []).map(({ id, title, mode, updatedAt, preview }) => ({
    id, title, mode, preview, createdAt: updatedAt, lastActiveAt: updatedAt,
  })).sort((a, b) => Number(b.mode === 'requested') - Number(a.mode === 'requested'));

  if (!staff && !data && !error) return <RouteLoading fullPage>Opening your workspace…</RouteLoading>;

  return (
    <DeskShell staff={staff}
      menu={staff && <DeskSectionMenu title="Staff sections"
        waiting={sessions.filter(session => session.mode === 'requested').length}
        links={sections.map(([id, label]) => ({ href: href(id), label, current: section === id }))} />}
      sidebar={(!staff || section === 'chats') && <ChatSidebar sessions={sessions} sessionId={section === 'chats' ? selected : null} name={staff ? data?.profile.displayName : data?.student.name}
        loading={!data && !error} creating={creating === 'new'} newChatDisabled={creating === 'copy'}
        staff={staff} onNewChat={staff ? undefined : () => void newConversation()} onSwitchSession={chooseConversation} />}
      navigation={<DeskNavigation home={workspaceId ? '/admin' : '/'} label={staff ? 'Staff workspace navigation' : undefined} links={staff ? [] : [
        { href: studentHref, label: 'Chat', current: section === 'chats' },
        { href: href('profile'), label: 'Profile', current: section === 'profile' },
      ]}
        viewSwitch={workspaceId ? undefined : staff
          ? { href: studentHref, label: 'Switch to student view' }
          : { href: staffHref, label: 'Switch to staff view' }}
        session={data && !workspaceId ? <WorkspaceLifetime lifetime={data.lifetime} onUpdate={lifetime => {
          setData(current => current ? { ...current, lifetime } : current);
        }} /> : undefined}
        actions={workspaceId && <WorkspaceSwitcher selected={workspaceId} />} />}
    >
      {workspaceId && <div className="desk-workspace-status">
        <p><strong>{data?.profile.displayName ?? 'School Workspace'}</strong> · {readOnly ? 'Viewing as super admin' : 'Assisting as staff'}</p>
        <PendingButton className="staff-button" disabled={!hasData} pending={assisting}
          pendingLabel={readOnly ? 'Starting assistance…' : 'Stopping assistance…'} onClick={toggleAssist}>
          {readOnly ? 'Assist as staff' : 'Stop assisting'}
        </PendingButton>
        <span className="workspace-muted" role="status">{connection === 'live' ? 'Live updates' : connection === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}</span>
      </div>}
      {error && <p className="workspace-error" role="alert">{error} <PendingButton className="workspace-button"
        disabled={Boolean(refreshAction)} pending={refreshAction === 'workspace'} pendingLabel="Retrying…"
        onClick={() => void refreshFromButton('workspace')}>Retry</PendingButton></p>}
      {!data && !error && <RouteLoading>Loading workspace…</RouteLoading>}
      {data && section === 'chats' && (threadError
        ? <section className="workspace-card"><p role="alert">{threadError}</p>
          <PendingButton className="workspace-button" disabled={Boolean(refreshAction)} pending={refreshAction === 'thread'}
            pendingLabel="Retrying…" onClick={() => void refreshFromButton('thread')}>Retry</PendingButton></section>
        : thread?.conversation.id === selected
          ? <WorkspaceChat key={`${staff}-${selected}`} thread={thread} staff={staff} workspaceId={workspaceId} assistToken={assistToken} readOnly={readOnly}
            staffHref={staffHref} state={chatStates[selected] ?? emptyChatState} lock={chatLocks.current}
            update={change => setChatStates(current => ({
              ...current, [selected]: { ...(current[selected] ?? emptyChatState), ...change },
            }))} onThread={acceptThread} onMode={acceptMode} />
          : <RouteLoading>{selected ? 'Loading conversation…' : 'Choose a conversation.'}</RouteLoading>)}
      {data && section === 'profile' && <main className="workspace-content desk-profile-page">
        <WorkspaceStudentProfile student={data.student} onSave={setData} />
        <section className="workspace-card"><h2>Bring a guest chat</h2>
          <p>Copy the latest public chat from this browser into your workspace.</p>
          <PendingButton className="workspace-button" disabled={creating === 'new'} pending={creating === 'copy'}
            pendingLabel="Copying…" onClick={() => void newConversation(true)}>Copy latest guest chat</PendingButton>
        </section>
      </main>}
      {data && section === 'dashboard' && <main className="staff-page">
        <header className="staff-page-heading">
          <div><h1>Workspace dashboard</h1><p>{data.profile.displayName} · activity in this session</p></div>
          <PendingButton className="staff-button" disabled={Boolean(refreshAction)} pending={refreshAction === 'dashboard'}
            pendingLabel="Refreshing…" onClick={() => void refreshFromButton('dashboard')}>Refresh</PendingButton>
        </header>
        {metrics && <DeskMetricsCards metrics={metrics} peopleLabel="Demo students" />}
        {data.conversations.length > 0 && <section className="staff-dashboard-section">
          <div className="workspace-heading-row"><h2>Recent conversations</h2><Link href={staffHref}>Open inbox</Link></div>
          <div className="workspace-table" role="region" aria-label="Recent conversations" tabIndex={0}>
            <table><thead><tr><th scope="col">Conversation</th><th scope="col">Status</th><th scope="col">Last message</th></tr></thead>
              <tbody>{data.conversations.slice(0, 5).map(conversation => <tr key={conversation.id}>
                <th scope="row"><Link href={href('chats', conversation.id)}>{conversation.title}</Link></th>
                <td><span className="staff-status" data-mode={conversation.mode}>{statusLabel[conversation.mode]}</span></td>
                <td><time dateTime={conversation.updatedAt}>{new Date(conversation.updatedAt).toLocaleString()}</time></td>
              </tr>)}</tbody>
            </table>
          </div>
        </section>}
        {!metrics && !metricsError && <RouteLoading>Loading activity…</RouteLoading>}
        {metricsError && <p className="workspace-error" role="alert">Could not load workspace activity.</p>}
      </main>}
      {data && section === 'sources' && <main className="staff-page"><WorkspaceSources sources={data.sources} onUpdate={loadData} workspaceId={workspaceId} assistToken={assistToken} readOnly={readOnly} /></main>}
      {data && section === 'students' && <main className="staff-page"><WorkspaceLeads student={data.student} /></main>}
      {data && section === 'settings' && <main className="staff-page">
        <h1>Settings</h1>
        <WorkspaceSettings workspaceId={workspaceId} assistToken={assistToken} readOnly={readOnly} onSave={() => void loadData()} />
        {!workspaceId && <WorkspaceProfile profile={data.profile} onSave={setData} />}
      </main>}
    </DeskShell>
  );
}
