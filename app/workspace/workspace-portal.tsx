'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnswerSources } from '@/app/chat/components/AnswerSources';
import { ChatHeader } from '@/app/chat/components/ChatHeader';
import { ChatInput } from '@/app/chat/components/ChatInput';
import { ChatModelSelector } from '@/app/chat/components/ChatModelSelector';
import { ChatSidebar } from '@/app/chat/components/ChatSidebar';
import { ChatMessageIdentity } from '@/app/chat/components/ChatMessageIdentity';
import { ChatMoreActions } from '@/app/chat/components/ChatMoreActions';
import { ChatTitle } from '@/app/chat/components/ChatTitle';
import { MessageList } from '@/app/chat/components/MessageList';
import { isModel, type ModelId } from '@/app/chat/constants';
import { DeskNavigation } from '@/app/components/DeskNavigation';
import { DeskShell } from '@/app/components/DeskShell';
import { PendingButton } from '@/app/components/PendingButton';
import { useToast } from '@/app/components/ToastProvider';
import { ReferenceMarkdown } from '@/app/components/ReferenceMarkdown';
import { RouteLoading } from '@/app/components/RouteLoading';
import { WorkspaceSwitcher } from '@/app/admin/workspace-switcher';
import { useMessageScroll } from '@/app/chat/components/use-message-scroll';
import { UNTITLED_CHAT } from '@/lib/chat-title';
import { messageTooLong } from '@/lib/message-limits';
import type { SessionMode } from '@/lib/types';
import { useEventSource } from '@/lib/use-event-source';
import { UUID_RE } from '@/lib/uuid';
import { COLLEGE_SCORECARD_QUESTION, COLLEGE_SCORECARD_SAMPLE_NAME } from '@/lib/workspace/college-scorecard';
import { DISCOVER_UNI_QUESTIONS, DISCOVER_UNI_SAMPLE_NAME } from '@/lib/workspace/discover-uni';
import { isStaffConversation, PRIMARY_STUDENT_ID } from '@/lib/workspace/contracts';
import type { WorkspaceConversation, WorkspaceData, WorkspaceMessage, WorkspaceMetrics, WorkspaceModeUpdate, WorkspaceThread } from '@/lib/workspace/contracts';
import { WorkspaceRequestError, workspaceApi, workspaceUrl } from './client-api';
import { WorkspaceLeads } from './workspace-leads';
import { WorkspaceStudentProfile } from './workspace-student-profile';
import { WorkspaceProfile } from './workspace-profile';
import { WorkspaceLifetime } from './workspace-lifetime';
import { WorkspacePage } from './workspace-page';
import { WorkspaceSources } from './workspace-sources';
import { WorkspaceSettings } from './workspace-settings';
import { WorkspaceDashboard } from './workspace-dashboard';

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
  busy?: 'message' | 'retry-reply' | 'summary' | 'model' | ChatAction;
  error: string;
};
const emptyChatState: ChatState = { draft: '', error: '' };

type NewChatDraft = {
  conversation: WorkspaceConversation;
  sourceQuery: string;
  sourceUrl: string;
  confirmedId?: string;
  error?: string;
};

function isOlderSnapshot(incoming: WorkspaceConversation, current: WorkspaceConversation) {
  const revisionDelta = (incoming.revision ?? 0) - (current.revision ?? 0);
  return revisionDelta < 0 || (revisionDelta === 0 && (
    (incoming.messageCount ?? 0) < (current.messageCount ?? 0) ||
    Date.parse(incoming.updatedAt) < Date.parse(current.updatedAt)
  ));
}

function WorkspaceChat({ thread, staff, studentName, starterQuestions, workspaceId, assistToken, readOnly, staffHref, state, update, lock, onThread, onMode, openingChat }: {
  thread: WorkspaceThread; staff: boolean; studentName?: string; starterQuestions: readonly string[]; workspaceId?: string; assistToken?: string; readOnly: boolean;
  staffHref: string; state: ChatState; update: (change: Partial<ChatState>) => void; lock: Set<string>;
  onThread: (thread: WorkspaceThread) => void; onMode: (mode: WorkspaceModeUpdate) => void;
  openingChat?: { error?: string; retry: () => void };
}) {
  const showToast = useToast();
  const { conversation } = thread;
  const { outgoing, draft, busy, error, retry } = state;
  const outgoingSaved = outgoing && thread.messages.some(message => message.clientMessageId === outgoing.clientMessageId);
  const messages = outgoing && !outgoingSaved ? [...thread.messages, outgoing] : thread.messages;
  const { id, mode } = conversation;
  const model = isModel(conversation.geminiModel) ? conversation.geminiModel : undefined;
  const summarizing = busy === 'summary';
  const hasMessages = thread.messages.some(message => message.kind !== 'summary');
  const lastTurn = thread.messages.findLast(message => message.kind !== 'summary');
  const lastVisibleTurn = outgoing && !outgoingSaved ? outgoing : lastTurn;
  const sending = busy === 'message' && !outgoing;
  const thinking = mode === 'ai' && lastVisibleTurn?.role === 'guest' && (busy === 'retry-reply'
    || (busy === 'message' && outgoing && lastVisibleTurn.clientMessageId === outgoing.clientMessageId));
  const canRetryReply = !staff && !readOnly && mode === 'ai' && lastTurn?.role === 'guest'
    && conversation.revision !== undefined && busy !== 'message';
  const draftRef = useRef<HTMLTextAreaElement>(null);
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
    if (openingChat || !text || lock.has(id) || !canReply || messageTooLong(text)) return;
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

  async function retryReply() {
    if (!canRetryReply || lock.has(id) || !lastTurn) return;
    lock.add(id);
    update({ busy: 'retry-reply', error: '' });
    followLatest();
    try {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, {
        method: 'POST',
        body: { action: 'retry-reply', messageId: lastTurn.id, revision: conversation.revision },
      });
      onThread(latest);
    } catch (failure) {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`).catch(() => null);
      if (latest) onThread(latest);
      const last = latest?.messages.findLast(message => message.kind !== 'summary');
      if (!last || last.id === lastTurn.id) {
        update({ error: failure instanceof Error ? failure.message : 'Could not retry the answer. Try again.' });
      }
    } finally {
      lock.delete(id);
      update({ busy: undefined });
    }
  }

  async function saveModel(next?: ModelId) {
    if (lock.has(id) || readOnly || next === model) return;
    const requestedModel = next ?? null;
    const confirmation = next ? `Gemini model set to ${next}.` : 'Workspace default restored.';
    lock.add(id);
    update({ busy: 'model', error: '' });
    try {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, {
        workspaceId, assistToken, method: 'POST', body: { action: 'model', model: requestedModel },
      }).catch(() => workspaceApi<WorkspaceThread>(`/conversations/${id}`, { workspaceId }).catch(() => null));
      if (latest) onThread(latest);
      if (latest?.conversation.geminiModel === requestedModel) showToast(confirmation);
      else update({ error: 'Could not save the chat model. Try again.' });
    } finally {
      lock.delete(id);
      update({ busy: undefined });
    }
  }

  if (!staff) return <>
    <ChatHeader title={conversation.title} mode={mode} hasMessages={hasMessages} busy={busy !== undefined}
      summarizing={summarizing} ending={busy === 'end'} resuming={busy === 'resume'} onSummarize={summarize}
      handoff={busy === 'request' ? 'request' : busy === 'leave' ? 'return' : undefined}
      onRequestHuman={() => void changeMode('request')} onSwitchToAI={() => void changeMode('leave')}
      onEnd={() => void changeMode('end')} onResume={() => void changeMode('resume')} />
    <MessageList messages={messages} mode={mode} pendingStatus={thinking ? 'thinking' : null}
      historyRef={historyRef} onHistoryScroll={onHistoryScroll} staffHref={staffHref} starterQuestions={starterQuestions}
      onPrompt={draft ? undefined : (prompt) => { update({ draft: prompt }); draftRef.current?.focus(); }} />
    {error && <p className="workspace-error" role="alert">{error}</p>}
    {canRetryReply && <div className="workspace-retry-actions">
      <button type="button" className="workspace-button" disabled={busy !== undefined}
        onClick={() => void retryReply()}>Retry AI answer</button>
    </div>}
    {openingChat?.error && <p className="workspace-error" role="alert">{openingChat.error} <button type="button"
      className="workspace-button" onClick={openingChat.retry}>Retry</button></p>}
    <ChatInput inputText={draft} isLoading={busy !== undefined} sending={openingChat ? !openingChat.error : sending}
      sendDisabled={Boolean(openingChat)} pendingLabel={openingChat ? 'Opening chat…' : undefined} mode={mode} textareaRef={draftRef}
      modelSelector={<ChatModelSelector selectedModel={model} defaultModelLabel="Workspace default"
        disabled={Boolean(openingChat) || busy !== undefined} saving={busy === 'model'} onSelect={saveModel} />}
      onInputChange={draft => update({ draft })} onSend={send} />
  </>;

  return (
    <section className="workspace-thread" aria-labelledby="workspace-thread-title">
      <header className="desk-chat-header">
        <div className="desk-chat-heading">
          <ChatTitle id="workspace-thread-title" heading="h2" title={conversation.title} />
          <span className="staff-status" data-mode={mode} role="status">{statusLabel[mode]}</span>
        </div>
        {!readOnly && <div className="chat-toolbar" role="group" aria-label="Conversation actions">
          {mode !== 'ended' && <>
            <PendingButton className="workspace-button" disabled={busy !== undefined}
              pending={busy === 'join' || (busy === 'leave' && mode !== 'requested')}
              pendingLabel={busy === 'leave' ? 'Returning to AI…' : 'Joining…'} onClick={() => changeMode(mode === 'human' ? 'leave' : 'join')}>
              {mode === 'human' ? 'Return to AI' : mode === 'requested' ? 'Accept & join' : 'Take over chat'}
            </PendingButton>
            {mode === 'requested' && <PendingButton className="workspace-button" disabled={busy !== undefined}
              pending={busy === 'leave'} pendingLabel="Returning to AI…" onClick={() => changeMode('leave')}>Return to AI</PendingButton>}
          </>}
          {mode === 'ended' && <PendingButton className="workspace-button" disabled={busy !== undefined}
            pending={busy === 'resume'} pendingLabel="Resuming…" onClick={() => void changeMode('resume')}>Resume chat</PendingButton>}
          <ChatMoreActions disabled={busy !== undefined} summarizing={summarizing} ending={busy === 'end'}
            onSummarize={hasMessages ? summarize : undefined} onEnd={mode !== 'ended' ? () => void changeMode('end') : undefined} />
        </div>}
      </header>
        <div ref={historyRef} onScroll={onHistoryScroll} className="workspace-history" role="region" aria-label="Messages" tabIndex={0}>
        {!messages.length && <p className="workspace-thread-empty">Student messages will appear here.</p>}
        {messages.map((message) => (
          <article key={message.id} className={message.kind === 'summary' ? 'desk-saved-summary' : 'workspace-message'}
            data-role={message.kind ?? message.role}>
            {message.kind === 'summary' ? <div className="desk-message-role">Conversation summary</div>
              : <ChatMessageIdentity role={message.role} staffView guestLabel={studentName} />}
            {message.role === 'ai'
              ? <div className="md-body"><ReferenceMarkdown>{message.text}</ReferenceMarkdown></div>
              : <p className="workspace-message-body">{message.text}</p>}
            <AnswerSources sources={message.sources} />
          </article>
        ))}
      </div>
      {error && <p className="workspace-error" role="alert">{error}</p>}
      {canReply && <ChatInput inputText={draft} isLoading={busy !== undefined} sending={sending}
        mode={mode} placeholder="Reply as staff…" inputLabel="Staff reply" textareaRef={draftRef}
        onInputChange={draft => update({ draft })} onSend={send} />}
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
  const discoverUniAdded = data?.sources.some(({ filename, enabled }) => filename === DISCOVER_UNI_SAMPLE_NAME && enabled !== false);
  const scorecardAdded = data?.sources.some(({ filename, enabled }) => filename === COLLEGE_SCORECARD_SAMPLE_NAME && enabled !== false);
  const starterQuestions = [
    ...(discoverUniAdded ? DISCOVER_UNI_QUESTIONS.slice(0, scorecardAdded ? 2 : 3) : []),
    ...(scorecardAdded ? [COLLEGE_SCORECARD_QUESTION] : []),
  ];
  const [defaultChat, setDefaultChat] = useState<string | null>(null);
  const allConversations = data?.conversations ?? [];
  const students = data?.students ?? [];
  const studentById = new Map(students.map(student => [student.id, student]));
  const studentParam = params.get('student');
  const linkedConversation = allConversations.find(({ id }) => id === chatParam);
  const student = (studentParam ? studentById.get(studentParam) : undefined)
    ?? (linkedConversation ? studentById.get(linkedConversation.studentId) : undefined)
    ?? students[0];
  const conversations = staff
    ? allConversations.filter(isStaffConversation)
    : allConversations.filter(conversation => conversation.studentId === student?.id);
  const preferredChat = chatParam && UUID_RE.test(chatParam) ? chatParam : defaultChat;
  const selected = conversations.some(({ id }) => id === preferredChat) ? preferredChat : conversations[0]?.id ?? null;
  const selectedStudentId = allConversations.find(({ id }) => id === selected)?.studentId;
  const [threads, setThreads] = useState<Record<string, WorkspaceThread>>({});
  const [chatStates, setChatStates] = useState<Record<string, ChatState>>({});
  const chatLocks = useRef(new Set<string>());
  const thread = selected ? threads[selected] : undefined;
  const [newChatDraft, setNewChatDraft] = useState<NewChatDraft>();
  const newChatSelection = useRef<string>();
  const visibleDraft = !staff && section === 'chats' && newChatDraft
    && newChatDraft.conversation.studentId === student?.id
    && (newChatDraft.sourceQuery === params.toString() || newChatDraft.confirmedId === selected) ? newChatDraft : undefined;
  const openingChat = visibleDraft && !visibleDraft.confirmedId ? visibleDraft : undefined;
  const displayedThread = openingChat ? { conversation: openingChat.conversation, messages: [] }
    : visibleDraft?.confirmedId ? threads[visibleDraft.confirmedId] : thread;
  const displayedId = displayedThread?.conversation.id ?? selected;
  const [metrics, setMetrics] = useState<WorkspaceMetrics | null>(null);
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
  const metricsRequest = useRef<AbortController | null>(null);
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
      const available = staff ? latest.conversations.filter(isStaffConversation) : latest.conversations;
      const firstWaiting = staff ? available.find(({ mode }) => mode === 'requested') : undefined;
      setDefaultChat((id) => (staff && !available.some((conversation) => conversation.id === id) ? null : id)
        ?? firstWaiting?.id ?? available[0]?.id ?? null);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (workspaceId && error instanceof WorkspaceRequestError && error.status === 404) router.replace('/admin');
      else if (!workspaceId && error instanceof WorkspaceRequestError && error.status === 401) router.replace('/workspace/start?expired=1');
      else setError('Could not refresh your workspace.');
    }
  }, [router, staff, workspaceId]);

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

  const loadMetrics = useCallback(async () => {
    if (section !== 'dashboard') return;
    metricsRequest.current?.abort();
    const controller = new AbortController();
    metricsRequest.current = controller;
    const { signal } = controller;
    try {
      const result = await workspaceApi<WorkspaceMetrics>('/metrics', { workspaceId, signal });
      if (signal.aborted) return;
      setMetrics(result);
      setMetricsError(false);
    } catch {
      if (!signal.aborted) setMetricsError(true);
    }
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
    void loadMetrics();
    return () => metricsRequest.current?.abort();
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

  const href = useCallback((view: string, id = selected, asStaff = staff, studentId = student?.id) => {
    const path = workspaceId ? '/admin/workspaces' : asStaff ? '/workspace/staff' : '/workspace';
    const search = new URLSearchParams({ view });
    if (workspaceId) search.set('workspace', workspaceId);
    else if (studentId && studentId !== PRIMARY_STUDENT_ID) search.set('student', studentId);
    if (id) search.set('chat', id);
    return `${path}?${search}`;
  }, [selected, staff, student?.id, workspaceId]);

  useEffect(() => {
    if (!visibleDraft?.confirmedId || chatParam === visibleDraft.confirmedId
      || newChatSelection.current !== visibleDraft.conversation.id || window.location.href !== visibleDraft.sourceUrl) return;
    // Keep the mounted composer through the transition from the local draft to the saved chat.
    window.history.replaceState(null, '', href('chats', visibleDraft.confirmedId));
  }, [visibleDraft, chatParam, href]);

  function chooseConversation(id: string) {
    window.history.replaceState(null, '', href('chats', id));
  }

  function switchConversation(id: string) {
    if (id === openingChat?.conversation.id) return;
    newChatSelection.current = undefined;
    setNewChatDraft(undefined);
    chooseConversation(id);
  }

  function switchStudent(id: string) {
    const conversation = allConversations.find(item => item.studentId === id);
    window.history.replaceState(null, '', href(section, conversation?.id ?? null, false, id));
  }

  async function newConversation(fromGuest = false) {
    if (newChatLock.current || !student) return;
    const empty = !fromGuest && !openingChat && conversations.find(conversation =>
      conversation.mode !== 'ended' && conversation.messageCount === 0 && !chatLocks.current.has(conversation.id));
    if (empty) {
      acceptThread({ conversation: empty, messages: [] });
      setThreadError('');
      switchConversation(empty.id);
      return;
    }
    const draft = fromGuest ? undefined : openingChat ? { ...openingChat, error: undefined } : {
      sourceQuery: params.toString(),
      sourceUrl: window.location.href,
      conversation: {
        id: crypto.randomUUID(), studentId: student.id, title: UNTITLED_CHAT, mode: 'ai' as const,
        updatedAt: new Date().toISOString(), messageCount: 0, hasStudentMessage: false,
      },
    };
    if (draft) {
      newChatSelection.current = draft.conversation.id;
      setNewChatDraft(draft);
    }
    newChatLock.current = true;
    setCreating(fromGuest ? 'copy' : 'new');
    setError('');
    try {
      const result = await workspaceApi<{ id: string; conversation?: WorkspaceConversation; copied?: boolean }>('/conversations', {
        method: 'POST', body: { fromGuest, studentId: student.id },
      });
      if (draft && !result.conversation) throw new Error('Could not confirm the new chat.');
      if (result.conversation) {
        const conversation = result.conversation;
        dataRequest.current?.abort();
        setData(current => current ? { ...current, conversations: [
          conversation, ...current.conversations.filter(item => item.id !== conversation.id),
        ] } : current);
        acceptThread({ conversation, messages: [] });
        setThreadError('');
      }
      if (draft) {
        const draftId = draft.conversation.id;
        setChatStates(current => {
          if (!current[draftId]) return current;
          const { [draftId]: started, ...remaining } = current;
          return { ...remaining, [result.id]: { ...(remaining[result.id] ?? emptyChatState), draft: started.draft } };
        });
        if (newChatSelection.current === draftId) {
          setNewChatDraft({ ...draft, confirmedId: result.id });
        }
      }
      if (fromGuest) {
        chooseConversation(result.id);
        setImportedChat({ id: result.id, copied: result.copied !== false });
        void loadData();
      }
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Could not open a conversation.';
      if (!draft) setError(message);
      else if (newChatSelection.current === draft.conversation.id) setNewChatDraft({ ...draft, error: message });
    } finally {
      newChatLock.current = false;
      setCreating(undefined);
    }
  }

  const staffChat = displayedThread?.conversation ?? allConversations.find(({ id }) => id === displayedId);
  const staffChatId = staffChat && isStaffConversation(staffChat) ? staffChat.id : null;
  const staffHref = href('chats', staffChatId, true);
  const studentHref = href('chats', selected, false, staff ? selectedStudentId ?? student?.id : student?.id);
  const hasData = Boolean(data?.profile.displayName);
  const displayedConversations = openingChat ? [openingChat.conversation, ...conversations] : conversations;
  const sessions = displayedConversations.map(({ id, studentId, title, mode, updatedAt, preview }) => ({
    id, title, mode, preview, studentName: staff ? studentById.get(studentId)?.name : undefined,
    createdAt: updatedAt, lastActiveAt: updatedAt,
  })).sort((a, b) => Number(b.mode === 'requested') - Number(a.mode === 'requested'));
  const sessionControl = data && !workspaceId && <WorkspaceLifetime lifetime={data.lifetime} onUpdate={lifetime => {
    setData(current => current ? { ...current, lifetime } : current);
  }} />;

  if (!staff && !data && !error) return <RouteLoading fullPage>Opening your workspace…</RouteLoading>;

  return (
    <DeskShell staff={staff}
      sidebar={section === 'chats' && <ChatSidebar sessions={sessions} sessionId={displayedId} name={staff ? data?.profile.displayName : student?.name}
        loading={!data && !error} newChatDisabled={Boolean(creating)}
        staff={staff} onNewChat={staff ? undefined : () => void newConversation()} onSwitchSession={switchConversation} />}
      navigation={<DeskNavigation home={workspaceId ? '/admin' : '/'} label={staff ? 'Staff workspace navigation' : undefined}
        workspaceSections={{
          collapseOnMobile: staff,
          waiting: staff ? sessions.filter(session => session.mode === 'requested').length : undefined,
        }}
        links={staff
          ? sections.map(([id, label]) => ({ href: href(id), label, current: section === id }))
          : [
            { href: studentHref, label: 'Chat', current: section === 'chats' },
            { href: href('profile'), label: 'Profile', current: section === 'profile' },
          ]}
        viewSwitch={workspaceId ? undefined : staff
          ? { href: studentHref, label: 'Student view', accessibleLabel: 'Switch to student view' }
          : { href: staffHref, label: 'Staff view', accessibleLabel: 'Switch to staff view' }}
        sessionControl={sessionControl}
        actions={workspaceId ? <WorkspaceSwitcher selected={workspaceId} /> : !staff && student && students.length > 1 && (
          <label className="desk-student-switch">
            <span className="sr-only">Demo student</span>
            <select value={student.id} disabled={Boolean(creating)} onChange={event => switchStudent(event.target.value)}>
              {students.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )} />}
    >
      {workspaceId && <div className="desk-workspace-status">
        <p><strong>{data?.profile.displayName ?? 'Education Workspace'}</strong> · {readOnly ? 'Viewing as super admin' : 'Assisting as staff'}</p>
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
      {data && section === 'chats' && (!displayedId
        ? <p className="workspace-inbox-empty">{staff ? 'Student messages and staff requests will appear here.' : 'Start a new chat for this student.'}</p>
        : displayedThread?.conversation.id === displayedId
          ? <WorkspaceChat key={`${staff}-${visibleDraft?.conversation.id ?? displayedId}`} thread={displayedThread} staff={staff} starterQuestions={starterQuestions} workspaceId={workspaceId} assistToken={assistToken} readOnly={readOnly}
            staffHref={staffHref} studentName={selectedStudentId ? studentById.get(selectedStudentId)?.name : undefined}
            state={chatStates[displayedId] ?? emptyChatState} lock={chatLocks.current}
            openingChat={openingChat ? { error: openingChat.error, retry: () => void newConversation() } : undefined}
            update={change => setChatStates(current => ({
              ...current, [displayedId]: { ...(current[displayedId] ?? emptyChatState), ...change },
            }))} onThread={acceptThread} onMode={acceptMode} />
          : threadError
          ? <section className="workspace-card"><p role="alert">{threadError}</p>
            <PendingButton className="workspace-button" disabled={Boolean(refreshAction)} pending={refreshAction === 'thread'}
              pendingLabel="Retrying…" onClick={() => void refreshFromButton('thread')}>Retry</PendingButton></section>
          : <RouteLoading>Loading conversation…</RouteLoading>)}
      {data && student && section === 'profile' && <WorkspacePage title="Student profile"
        description="Use fictional details. Staff can review this profile in the workspace." narrow>
        <WorkspaceStudentProfile student={student} onSave={setData} />
        <section className="workspace-page-section workspace-card">
          <h2>Bring a guest chat</h2>
          <p>Copy the latest public chat from this browser to this student’s chat history.</p>
          <PendingButton className="workspace-button" disabled={creating === 'new'} pending={creating === 'copy'}
            pendingLabel="Copying…" onClick={() => void newConversation(true)}>Copy latest guest chat</PendingButton>
        </section>
      </WorkspacePage>}
      {data && section === 'dashboard' && <WorkspaceDashboard name={data.profile.displayName ?? undefined}
        conversations={conversations} students={studentById} sourceCount={data.sources.length}
        metrics={metrics} metricsError={metricsError} refreshing={refreshAction === 'dashboard'}
        onRefresh={() => void refreshFromButton('dashboard')} chatHref={(id) => href('chats', id)} />}
      {data && section === 'sources' && <WorkspaceSources sources={data.sources} onUpdate={loadData}
        workspaceId={workspaceId} assistToken={assistToken} readOnly={readOnly} pdfUploadsEnabled={data.pdfUploadsEnabled}
        websiteImportsEnabled={data.websiteImportsEnabled} />}
      {data && section === 'students' && <WorkspaceLeads students={students} studentLimit={data.studentLimit}
        workspaceId={workspaceId} assistToken={assistToken} readOnly={readOnly} onSave={setData} />}
      {data && section === 'settings' && <WorkspacePage title="Settings">
        <div className="desk-settings-grid">
          <WorkspaceSettings workspaceId={workspaceId} assistToken={assistToken} readOnly={readOnly} onSave={() => void loadData()} />
          {!workspaceId && <WorkspaceProfile profile={data.profile} onSave={setData} />}
        </div>
      </WorkspacePage>}
    </DeskShell>
  );
}
