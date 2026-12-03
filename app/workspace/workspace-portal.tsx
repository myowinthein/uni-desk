'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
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
import { useMessageScroll, type MessageScrollPositions } from '@/app/chat/components/use-message-scroll';
import { UNTITLED_CHAT } from '@/lib/chat-title';
import { messageTooLong } from '@/lib/message-limits';
import type { SessionMode } from '@/lib/types';
import { useEventSource } from '@/lib/use-event-source';
import { UUID_RE } from '@/lib/uuid';
import { COLLEGE_SCORECARD_QUESTION, COLLEGE_SCORECARD_SAMPLE_NAME } from '@/lib/workspace/college-scorecard';
import { DISCOVER_UNI_QUESTIONS, DISCOVER_UNI_SAMPLE_NAME } from '@/lib/workspace/discover-uni';
import { isStaffConversation, PRIMARY_STUDENT_ID } from '@/lib/workspace/contracts';
import type { StudentWorkspaceSeed, WorkspaceConversation, WorkspaceConversationUpdate, WorkspaceData, WorkspaceEvent, WorkspaceLifetimeData, WorkspaceMessage, WorkspaceMetrics, WorkspaceRoster, WorkspaceStudent, WorkspaceThread } from '@/lib/workspace/contracts';
import { studentResourceVersion, type StudentWorkspaceSync } from '@/lib/workspace/student-sync';
import { WorkspaceRequestError, workspaceApi, workspaceInvalidatedEvent, workspaceRequestOrigin, workspaceUrl } from './client-api';
import { createStudentReadCache, studentRosterFreshMs, studentThreadFreshMs } from './student-read-cache';
import { clearStudentSnapshot, storeStudentSnapshot, type StudentWorkspaceSnapshot } from './student-snapshot';
import { mergeWorkspaceThreadChanges, workspaceThreadCursor } from './student-thread';
import { watchWorkspaceLifecycle } from './workspace-lifecycle';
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

function mergeConversationSnapshot(incoming: WorkspaceConversation, current?: WorkspaceConversation) {
  if (!current || !isOlderSnapshot(incoming, current)) return incoming;
  if ((incoming.messageCount ?? 0) <= (current.messageCount ?? 0)) return current;
  return { ...current, messageCount: incoming.messageCount, preview: incoming.preview, hasStudentMessage: incoming.hasStudentMessage };
}

function WorkspaceChat({ thread, staff, studentName, starterQuestions, programOfInterest, workspaceId, assistToken, studentWorkspaceKey, readOnly, staffHref, state, update: updateState, onDraft, scrollPositions, lock, onThread, onMode, openingChat }: {
  thread: WorkspaceThread; staff: boolean; studentName?: string; starterQuestions: readonly string[]; workspaceId?: string; assistToken?: string; readOnly: boolean;
  studentWorkspaceKey?: string;
  staffHref: string; state: ChatState; update: (change: Partial<ChatState>) => void; lock: Set<string>;
  onThread: (thread: WorkspaceThread) => void; onMode: (mode: WorkspaceConversationUpdate) => void;
  onDraft: (id: string, draft: string) => void;
  programOfInterest?: string;
  scrollPositions?: MessageScrollPositions;
  openingChat?: { error?: string; retry: () => void };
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
  const model = isModel(conversation.geminiModel) ? conversation.geminiModel : undefined;
  const summarizing = busy === 'summary';
  const hasMessages = thread.messages.some(message => message.kind !== 'summary');
  const lastTurn = thread.messages.findLast(message => message.kind !== 'summary');
  const lastVisibleTurn = outgoing && !outgoingSaved ? outgoing : lastTurn;
  const replyDeadline = Date.parse(lastTurn?.replyPendingUntil ?? '');
  const [elapsedReply, setElapsedReply] = useState(0);
  const awaitingReply = !staff && mode === 'ai' && lastTurn?.role === 'guest' && lastTurn.replyRevision === conversation.revision
    && replyDeadline > Math.max(Date.now(), elapsedReply);
  useEffect(() => {
    if (!awaitingReply) return;
    const timer = setTimeout(() => setElapsedReply(Date.now()), Math.max(0, replyDeadline - Date.now()));
    return () => clearTimeout(timer);
  }, [awaitingReply, replyDeadline]);
  const sending = busy === 'message' && !outgoing;
  const thinking = awaitingReply || (mode === 'ai' && lastVisibleTurn?.role === 'guest' && (busy === 'retry-reply'
    || (busy === 'message' && outgoing && lastVisibleTurn.clientMessageId === outgoing.clientMessageId)));
  const canRetryReply = !staff && !readOnly && mode === 'ai' && lastTurn?.role === 'guest'
    && conversation.revision !== undefined && !thinking && busy !== 'message';
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const fillPrompt = useCallback((prompt: string) => {
    const current = draftRef.current?.value;
    if (!current?.trim()) changeDraft(prompt);
    draftRef.current?.focus();
  }, [changeDraft]);
  const { historyRef, onHistoryScroll, followLatest } = useMessageScroll(id, messages, thinking ? 'thinking' : busy, scrollPositions);
  const canReply = !readOnly && (staff ? mode === 'human' : mode !== 'ended');
  const requestScope = { workspaceId, assistToken, studentWorkspaceKey };
  const after = studentWorkspaceKey ? workspaceThreadCursor(thread) : undefined;
  const changes = studentWorkspaceKey ? { response: 'changes', after } : {};
  const threadPath = `/conversations/${id}${after ? `?after=${after}` : ''}`;

  async function changeMode(action: ChatAction) {
    if (lock.has(id) || readOnly) return;
    lock.add(id);
    update({ busy: action, error: '' });
    try {
      if (studentWorkspaceKey || action === 'end' || action === 'resume') {
        const { conversation } = await workspaceApi<{ conversation: WorkspaceConversationUpdate }>(`/conversations/${id}`, {
          ...requestScope, method: 'POST', body: { action, response: 'metadata' },
        });
        onMode(conversation);
      } else {
        const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, { ...requestScope, method: 'POST', body: { action } });
        onThread(latest);
      }
    } catch (failure) {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, requestScope).catch(() => null);
      if (latest) onThread(latest);
      const alreadyChanged = (action === 'end' && latest?.conversation.mode === 'ended')
        || (action === 'resume' && latest && latest.conversation.mode !== 'ended')
        || (action === 'request' && latest?.conversation.mode === 'requested')
        || (action === 'leave' && latest?.conversation.mode === 'ai');
      if (!alreadyChanged) update({ error: failure instanceof Error ? failure.message : 'Could not confirm the change. Try again.' });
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
      if (retryTurn && !studentWorkspaceKey) {
        const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`, requestScope).catch(() => null);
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
        update({
          retry: undefined,
          ...(latest ? { outgoing: undefined } : {}),
          error: failure instanceof WorkspaceRequestError ? failure.message : 'Your message was saved. The connection was interrupted while receiving the reply.',
        });
      } else {
        update({
          outgoing: undefined,
          draft: lastDraft.current || text,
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
      const latest = studentWorkspaceKey && await workspaceApi<WorkspaceThread>(threadPath, requestScope).catch(() => null);
      if (latest) onThread(latest);
      if (!latest || latest.messages.at(-1)?.kind !== 'summary') {
        update({ error: failure instanceof Error ? failure.message : 'Could not save a summary.' });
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
      const latest = await workspaceApi<{ conversation: WorkspaceConversationUpdate }>(`/conversations/${id}`, {
        ...requestScope, method: 'POST', body: { action: 'model', model: requestedModel, response: 'metadata' },
      }).catch(() => workspaceApi<WorkspaceThread>(`/conversations/${id}`, requestScope).catch(() => null));
      if (latest) {
        if ('messages' in latest) onThread(latest);
        else onMode(latest.conversation);
      }
      if (latest?.conversation.geminiModel === requestedModel) showToast(confirmation);
      else update({ error: 'Could not save the chat model. Try again.' });
    } finally {
      lock.delete(id);
      update({ busy: undefined });
    }
  }

  if (!staff) return <>
    <ChatHeader title={conversation.title} mode={mode} hasMessages={hasMessages} busy={busy !== undefined}
      summarizing={summarizing} summaryDisabled={Boolean(thinking)} ending={busy === 'end'} resuming={busy === 'resume'} onSummarize={summarize}
      handoff={busy === 'request' ? 'request' : busy === 'leave' ? 'return' : undefined}
      onRequestHuman={() => void changeMode('request')} onSwitchToAI={() => void changeMode('leave')}
      onEnd={() => void changeMode('end')} onResume={() => void changeMode('resume')} />
    <MessageList messages={messages} mode={mode} pendingStatus={thinking ? 'thinking' : null}
      historyRef={historyRef} onHistoryScroll={onHistoryScroll} staffHref={staffHref} starterQuestions={starterQuestions}
      onPrompt={draft.trim() ? undefined : fillPrompt} programOfInterest={programOfInterest} />
    {(error || (canRetryReply && lastTurn?.replyError)) && <p className="workspace-error" role="alert">{error || lastTurn?.replyError}</p>}
    {canRetryReply && <div className="workspace-retry-actions">
      <button type="button" className="workspace-button" disabled={busy !== undefined}
        onClick={() => void retryReply()}>Retry AI answer</button>
    </div>}
    {openingChat?.error && <p className="workspace-error" role="alert">{openingChat.error} <button type="button"
      className="workspace-button" onClick={openingChat.retry}>Retry</button></p>}
    <ChatInput inputText={draft} isLoading={busy !== undefined} allowDraftWhileLoading={busy !== 'message'} sending={openingChat ? !openingChat.error : sending}
      sendDisabled={Boolean(openingChat || thinking)} pendingLabel={openingChat ? 'Opening chat…' : undefined} mode={mode} textareaRef={draftRef}
      modelSelector={<ChatModelSelector selectedModel={model} defaultModelLabel="Workspace default"
        disabled={Boolean(openingChat) || busy !== undefined} saving={busy === 'model'} onSelect={saveModel} />}
      onInputChange={changeDraft} onSend={send} />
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
        onInputChange={changeDraft} onSend={send} />}
    </section>
  );
}

export function WorkspacePortal({ staff = false, workspaceId, studentSeed, studentSnapshot, checkOnConnect = false }: {
  staff?: boolean; workspaceId?: string; studentSeed?: StudentWorkspaceSeed; studentSnapshot?: StudentWorkspaceSnapshot; checkOnConnect?: boolean;
}) {
  staff ||= Boolean(workspaceId);
  const params = useSearchParams();
  const chatParam = params.get('chat');
  const section = staff ? sections.find(([id]) => id === params.get('view'))?.[0] ?? (chatParam ? 'chats' : 'dashboard')
    : params.get('view') === 'profile' ? 'profile' : 'chats';
  const router = useRouter();
  const studentWorkspaceKey = studentSeed?.workspaceKey;
  const [data, setData] = useState<WorkspaceData | null>(() => studentSeed ? {
    ...studentSeed.roster, lifetime: studentSeed.lifetime, sources: [], conversations: studentSeed.chat?.conversations ?? [],
  } : null);
  const [studentCache] = useState(() => createStudentReadCache(studentSeed ? [
    'roster', 'lifetime', ...(studentSeed.chat ? [`list:${studentSeed.studentId}`, 'prompts'] : []),
    ...Object.keys(studentSnapshot?.threads ?? {}).map(id => `thread:${id}`),
  ] : [], Date.now, studentSnapshot?.readAt));
  const [loadedStudentLists, setLoadedStudentLists] = useState(() => new Set(studentSeed?.chat ? [studentSeed.studentId] : []));
  const [studentPrompts, setStudentPrompts] = useState(studentSeed?.chat?.prompts ?? []);
  const changeVersion = useRef(0);
  const syncRequest = useRef<AbortController>();
  const [checkingLifetime, setCheckingLifetime] = useState(false);
  const [lifetimeCheckError, setLifetimeCheckError] = useState(false);
  const lifetimeCheck = useRef<Promise<void>>();
  const requireLifetimeCheck = useRef(false);
  const discoverUniAdded = data?.sources.some(({ filename, enabled }) => filename === DISCOVER_UNI_SAMPLE_NAME && enabled !== false);
  const scorecardAdded = data?.sources.some(({ filename, enabled }) => filename === COLLEGE_SCORECARD_SAMPLE_NAME && enabled !== false);
  const starterQuestions = studentSeed ? studentPrompts : [
    ...(discoverUniAdded ? DISCOVER_UNI_QUESTIONS.slice(0, scorecardAdded ? 2 : 3) : []),
    ...(scorecardAdded ? [COLLEGE_SCORECARD_QUESTION] : []),
  ];
  const [defaultChat, setDefaultChat] = useState<string | null>(null);
  const [selectedChats, setSelectedChats] = useState<Record<string, string>>(() => studentSnapshot?.selectedChats ?? {});
  const allConversations = studentSeed && data ? [...data.conversations].sort((a, b) =>
    Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id)) : data?.conversations ?? [];
  const students = data?.students ?? [];
  const studentById = new Map(students.map(student => [student.id, student]));
  const studentParam = params.get('student');
  const linkedConversation = allConversations.find(({ id }) => id === chatParam);
  const student = (studentParam ? studentById.get(studentParam) : undefined)
    ?? (linkedConversation ? studentById.get(linkedConversation.studentId) : undefined)
    ?? (studentSeed ? studentById.get(studentSeed.studentId) : undefined)
    ?? students[0];
  const studentId = student?.id;
  const conversations = staff
    ? allConversations.filter(isStaffConversation)
    : allConversations.filter(conversation => conversation.studentId === student?.id);
  const preferredChat = chatParam && UUID_RE.test(chatParam) ? chatParam.toLowerCase()
    : studentWorkspaceKey && studentId ? selectedChats[studentId] ?? null : defaultChat;
  const selected = conversations.some(({ id }) => id === preferredChat) ? preferredChat : conversations[0]?.id ?? null;
  const selectedStudentId = allConversations.find(({ id }) => id === selected)?.studentId;
  const [threads, setThreads] = useState<Record<string, WorkspaceThread>>(() => {
    if (studentSnapshot) return studentSnapshot.threads;
    const initialThread = studentSeed?.chat?.thread;
    return initialThread ? { [initialThread.conversation.id]: initialThread } : {};
  });
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  const chatDrafts = useRef<Record<string, string>>({});
  const scrollPositions = useRef<MessageScrollPositions>(new Map());
  const recordDraft = useCallback((id: string, draft: string) => {
    if (!studentWorkspaceKey || studentCache.active()) chatDrafts.current[id] = draft;
  }, [studentCache, studentWorkspaceKey]);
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
  const [creating, setCreating] = useState(false);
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
  const lifetime = data?.lifetime;
  const clientDeadline = useMemo(() => {
    if (!studentWorkspaceKey || !lifetime) return undefined;
    const expiresAt = Date.parse(lifetime.expiresAt);
    return lifetime.serverNow ? Date.now() + Math.max(0, expiresAt - Date.parse(lifetime.serverNow)) : expiresAt;
  }, [lifetime, studentWorkspaceKey]);

  useEffect(() => () => { studentCache.abortReads(); syncRequest.current?.abort(); }, [studentCache]);

  useEffect(() => {
    if (!studentWorkspaceKey || !studentId || !data || !studentCache.active()) return;
    const { student, students, studentLimit, profile, lifetime } = data;
    const orderedThreads = Object.values(threads).sort((a, b) =>
      Number(b.conversation.id === selected) - Number(a.conversation.id === selected)
        || Date.parse(b.conversation.updatedAt) - Date.parse(a.conversation.updatedAt));
    storeStudentSnapshot({
      seed: {
        workspaceKey: studentWorkspaceKey, studentId, lifetime, roster: { student, students, studentLimit, profile },
        ...(loadedStudentLists.has(studentId) && { chat: {
          conversations: data.conversations.filter(item => item.studentId === studentId), prompts: studentPrompts,
        } }),
      },
      threads: Object.fromEntries(orderedThreads.map(thread => [thread.conversation.id, thread])),
      readAt: studentCache.timestamps(), selectedChats,
    });
  }, [data, loadedStudentLists, selected, selectedChats, studentCache, studentId, studentPrompts, studentWorkspaceKey, threads]);

  const closeStudentWorkspace = useCallback((navigate = true) => {
    if (!studentCache.active()) return;
    studentCache.close();
    syncRequest.current?.abort();
    clearStudentSnapshot(studentWorkspaceKey);
    setData(null);
    setThreads({});
    chatDrafts.current = {};
    scrollPositions.current.clear();
    setChatStates({});
    setNewChatDraft(undefined);
    setStudentPrompts([]);
    setLoadedStudentLists(new Set());
    if (navigate) window.location.replace('/workspace/start?expired=1');
  }, [studentCache, studentWorkspaceKey]);

  useEffect(() => {
    if (!studentWorkspaceKey) return;
    function onInvalidated(event: Event) {
      if ((event as CustomEvent<string>).detail === studentWorkspaceKey) closeStudentWorkspace();
    }
    window.addEventListener(workspaceInvalidatedEvent, onInvalidated);
    return () => window.removeEventListener(workspaceInvalidatedEvent, onInvalidated);
  }, [closeStudentWorkspace, studentWorkspaceKey]);

  const readStudentResource = useCallback(<T,>(resource: string, signal: AbortSignal, student?: string) => {
    const query = new URLSearchParams({ resource, workspaceKey: studentWorkspaceKey ?? '' });
    if (student) query.set('student', student);
    return workspaceApi<T>(`/student-view?${query}`, { signal, studentWorkspaceKey });
  }, [studentWorkspaceKey]);

  const acceptLifetime = useCallback((next: WorkspaceLifetimeData) => {
    if (studentWorkspaceKey && !studentCache.active()) return;
    setData(current => current && Date.parse(next.expiresAt) >= Date.parse(current.lifetime.expiresAt)
      ? { ...current, lifetime: next } : current);
  }, [studentCache, studentWorkspaceKey]);

  const lifecycleKey = workspaceId ? undefined : studentWorkspaceKey ?? data?.workspaceKey;
  useEffect(() => {
    if (!lifecycleKey) return;
    return watchWorkspaceLifecycle(notice => {
      if (!notice || notice.workspaceKey !== lifecycleKey) return;
      if (notice.kind === 'extended') acceptLifetime(notice.lifetime);
      if (notice.kind === 'ended') {
        if (studentWorkspaceKey) closeStudentWorkspace();
        else window.location.replace('/workspace/start?expired=1');
      }
    });
  }, [acceptLifetime, closeStudentWorkspace, lifecycleKey, studentWorkspaceKey]);

  const verifyStudentLifetime = useCallback((block = false) => {
    if (!studentWorkspaceKey || !studentCache.active()) return;
    if (block) {
      requireLifetimeCheck.current = true;
      setCheckingLifetime(true);
    }
    if (lifetimeCheck.current) return;
    setLifetimeCheckError(false);
    studentCache.invalidate('lifetime');
    lifetimeCheck.current = studentCache.read('lifetime', 0,
      signal => readStudentResource<WorkspaceLifetimeData>('lifetime', signal), acceptLifetime,
    ).then(() => {
      requireLifetimeCheck.current = false;
    }).catch(() => {
      if (studentCache.active() && (requireLifetimeCheck.current || (clientDeadline !== undefined && Date.now() >= clientDeadline))) {
        requireLifetimeCheck.current = true;
        setLifetimeCheckError(true);
      }
    }).finally(() => {
      lifetimeCheck.current = undefined;
      if (studentCache.active()) setCheckingLifetime(false);
    });
  }, [acceptLifetime, clientDeadline, readStudentResource, studentCache, studentWorkspaceKey]);

  const expireStudentView = useCallback(() => verifyStudentLifetime(true), [verifyStudentLifetime]);
  const endStudentView = useCallback(() => closeStudentWorkspace(false), [closeStudentWorkspace]);

  const acceptStudentRoster = useCallback((roster: WorkspaceRoster) => {
    changeVersion.current++;
    const ids = new Set(roster.students.map(({ id }) => id));
    setData(current => current ? {
      ...current, ...roster, conversations: current.conversations.filter(conversation => ids.has(conversation.studentId)),
    } : current);
    setThreads(current => Object.fromEntries(Object.entries(current).filter(([, thread]) => ids.has(thread.conversation.studentId))));
    setLoadedStudentLists(current => new Set([...current].filter(id => ids.has(id))));
  }, []);

  const loadStudentRoster = useCallback(() => studentCache.read('roster', studentRosterFreshMs,
    signal => readStudentResource<WorkspaceRoster>('roster', signal), acceptStudentRoster,
  ), [acceptStudentRoster, readStudentResource, studentCache]);

  const acceptStudentList = useCallback((id: string, list: WorkspaceConversation[]) => {
    changeVersion.current++;
    const ids = new Set(list.map(conversation => conversation.id));
    setData(current => {
      if (!current?.students.some(student => student.id === id)) return current;
      const known = new Map(current.conversations.filter(conversation => conversation.studentId === id).map(item => [item.id, item]));
      const next = list.map(item => mergeConversationSnapshot(item, known.get(item.id)));
      return { ...current, conversations: [...current.conversations.filter(item => item.studentId !== id), ...next] };
    });
    setThreads(current => Object.fromEntries(Object.entries(current).filter(([chatId, thread]) =>
      thread.conversation.studentId !== id || ids.has(chatId))));
    setLoadedStudentLists(current => new Set(current).add(id));
  }, []);

  const loadStudentConversations = useCallback((id: string) => {
    return studentCache.read(`list:${id}`, studentThreadFreshMs,
      signal => readStudentResource<WorkspaceConversation[]>('conversations', signal, id), list => acceptStudentList(id, list));
  }, [acceptStudentList, readStudentResource, studentCache]);

  const acceptStudentPrompts = useCallback((prompts: string[]) => {
    changeVersion.current++;
    setStudentPrompts(prompts);
  }, []);

  const loadStudentPrompts = useCallback(() => studentCache.read('prompts', studentRosterFreshMs,
    signal => readStudentResource<string[]>('prompts', signal), acceptStudentPrompts,
  ), [acceptStudentPrompts, readStudentResource, studentCache]);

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

  const acceptThread = useCallback(function accept(incoming: WorkspaceThread) {
    const id = incoming.conversation.id;
    if (studentWorkspaceKey) {
      if (!studentCache.active()) return;
      changeVersion.current++;
      if (!mergeWorkspaceThreadChanges(incoming, threadsRef.current[id])) {
        studentCache.invalidate(`thread:${id}`);
        void workspaceApi<WorkspaceThread>(`/conversations/${id}`, { studentWorkspaceKey }).then(accept)
          .catch(() => { if (studentCache.active()) setThreadError('Could not refresh the conversation.'); });
        return;
      }
      studentCache.remember(`thread:${id}`);
      studentCache.fence(`list:${incoming.conversation.studentId}`);
    }
    setThreads(current => {
      const previous = current[id];
      const latest = mergeWorkspaceThreadChanges(incoming, previous);
      if (!latest) return current;
      const conversation = mergeConversationSnapshot(latest.conversation, previous?.conversation);
      if (previous && conversation === previous.conversation) return current;
      return { ...current, [id]: { conversation, messages: latest.messages } };
    });
    setData(current => current ? { ...current, conversations: current.conversations.map(conversation =>
      conversation.id === id ? mergeConversationSnapshot(incoming.conversation, conversation) : conversation) } : current);
  }, [studentCache, studentWorkspaceKey]);

  function acceptMode(mode: WorkspaceConversationUpdate) {
    if (studentWorkspaceKey) {
      if (!studentCache.active()) return;
      changeVersion.current++;
      const owner = allConversations.find(item => item.id === mode.id)?.studentId;
      if (owner) studentCache.fence(`list:${owner}`);
      studentCache.invalidatePending(`thread:${mode.id}`);
    }
    setThreads(current => {
      const thread = current[mode.id];
      if (!thread || isOlderSnapshot({ ...thread.conversation, ...mode }, thread.conversation)) return current;
      return { ...current, [mode.id]: { ...thread, conversation: { ...thread.conversation, ...mode } } };
    });
    setData(current => current ? { ...current, conversations: current.conversations.map(conversation =>
      conversation.id === mode.id && !isOlderSnapshot({ ...conversation, ...mode }, conversation) ? { ...conversation, ...mode } : conversation) } : current);
  }

  function acceptStudentConversation(conversation: WorkspaceConversation) {
    if (!studentCache.active()) return;
    changeVersion.current++;
    studentCache.fence(`list:${conversation.studentId}`);
    setData(current => {
      if (!current?.students.some(student => student.id === conversation.studentId)) return current;
      const known = current.conversations.find(item => item.id === conversation.id);
      if (known && isOlderSnapshot(conversation, known)) return current;
      return { ...current, conversations: [conversation, ...current.conversations.filter(item => item.id !== conversation.id)] };
    });
  }

  function acceptStudentProfile(saved: WorkspaceStudent) {
    if (!studentCache.active()) return;
    changeVersion.current++;
    studentCache.fence('roster');
    setData(current => current ? {
      ...current, students: current.students.map(student => student.id === saved.id ? saved : student),
      student: current.student.id === saved.id ? saved : current.student,
    } : current);
  }

  const loadThread = useCallback(async () => {
    if (!selected || section !== 'chats') return;
    if (studentWorkspaceKey) {
      try {
        await studentCache.read(`thread:${selected}`, studentThreadFreshMs,
          async signal => {
            const previous = threadsRef.current[selected];
            const after = workspaceThreadCursor(previous);
            const route = `/conversations/${selected}`;
            const latest = await workspaceApi<WorkspaceThread>(`${route}${after ? `?after=${after}` : ''}`, { studentWorkspaceKey, signal });
            return mergeWorkspaceThreadChanges(latest, previous) ? latest : workspaceApi<WorkspaceThread>(route, { studentWorkspaceKey, signal });
          },
          latest => { acceptThread(latest); setThreadError(''); },
        );
      } catch (failure) {
        if (!studentCache.active()) return;
        if (failure instanceof WorkspaceRequestError && failure.status === 404 && studentId) {
          setThreads(current => Object.fromEntries(Object.entries(current).filter(([id]) => id !== selected)));
          studentCache.invalidate(`list:${studentId}`);
          void loadStudentConversations(studentId).catch(() => setError('Could not refresh your conversations.'));
        }
        setThreadError(failure instanceof Error ? failure.message : 'Could not load the conversation.');
      }
      return;
    }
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
  }, [selected, section, workspaceId, acceptThread, loadStudentConversations, studentCache, studentId, studentWorkspaceKey]);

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

  const loadStudentChatList = useCallback((id: string) => {
    return studentCache.read(`list:${id}`, studentThreadFreshMs, signal => {
      const query = new URLSearchParams({ resource: 'chat', workspaceKey: studentWorkspaceKey ?? '', student: id });
      if (preferredChat) query.set('chat', preferredChat);
      if (!studentCache.isFresh('prompts', studentRosterFreshMs)) query.set('prompts', '1');
      return workspaceApi<{ conversations: WorkspaceConversation[]; prompts?: string[]; thread?: WorkspaceThread }>(
        `/student-view?${query}`, { studentWorkspaceKey, signal });
    }, result => {
      acceptStudentList(id, result.conversations);
      if (result.thread) acceptThread(result.thread);
      if (result.prompts) {
        studentCache.remember('prompts');
        acceptStudentPrompts(result.prompts);
      }
    });
  }, [acceptStudentList, acceptStudentPrompts, acceptThread, preferredChat, studentCache, studentWorkspaceKey]);

  useEffect(() => {
    if (studentWorkspaceKey) return;
    void loadData();
    return () => dataRequest.current?.abort();
  }, [loadData, studentWorkspaceKey]);

  useEffect(() => {
    setThreadError('');
    if (studentWorkspaceKey) return;
    void loadThread();
    return () => threadRequest.current?.abort();
  }, [loadThread, studentWorkspaceKey]);

  useEffect(() => {
    void loadMetrics();
    return () => metricsRequest.current?.abort();
  }, [loadMetrics]);

  const refresh = useCallback(async () => {
    await Promise.all([loadData(), loadThread(), loadMetrics()]);
  }, [loadData, loadThread, loadMetrics]);

  const refreshStudentView = useCallback(async (force = false) => {
    if (!studentWorkspaceKey || !studentCache.active()) return;
    if (force) {
      studentCache.invalidate('roster');
      studentCache.invalidate('prompts');
      if (studentId) studentCache.invalidate(`list:${studentId}`);
      if (selected) studentCache.invalidate(`thread:${selected}`);
    }
    try {
      const visibleChat = section === 'chats' && studentId;
      const neededChatList = visibleChat && !loadedStudentLists.has(visibleChat);
      await Promise.all(neededChatList ? [loadStudentRoster(), loadStudentChatList(visibleChat)] : [
        loadStudentRoster(),
        visibleChat && loadStudentConversations(visibleChat),
        visibleChat && loadStudentPrompts(),
        visibleChat && loadThread(),
      ]);
      if (studentCache.active()) setError('');
    } catch {
      if (studentCache.active()) setError('Could not refresh your workspace.');
    }
  }, [loadStudentChatList, loadStudentConversations, loadedStudentLists, loadStudentPrompts, loadStudentRoster, loadThread, section, selected, studentCache, studentId, studentWorkspaceKey]);

  useEffect(() => { void refreshStudentView(); }, [refreshStudentView]);

  useEffect(() => {
    if (!studentWorkspaceKey) return;
    function onVisible() {
      if (document.hidden) return;
      if (clientDeadline !== undefined && Date.now() >= clientDeadline) expireStudentView();
      else void refreshStudentView();
    }
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) {
        verifyStudentLifetime(true);
        void refreshStudentView(true);
      }
    }
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [clientDeadline, expireStudentView, refreshStudentView, studentWorkspaceKey, verifyStudentLifetime]);

  async function refreshFromButton(action: NonNullable<typeof refreshAction>) {
    if (refreshAction) return;
    setRefreshAction(action);
    try {
      if (studentWorkspaceKey && action === 'thread' && selected) studentCache.invalidate(`thread:${selected}`);
      await (action === 'thread' ? loadThread() : studentWorkspaceKey ? refreshStudentView(true) : refresh());
    } finally {
      setRefreshAction(undefined);
    }
  }

  async function reconnectStudentView() {
    if (!studentWorkspaceKey || !data || !studentCache.active()) return;
    if (document.hidden) {
      studentCache.invalidate('roster'); studentCache.invalidate('prompts');
      studentCache.invalidatePrefix('list:'); studentCache.invalidatePrefix('thread:');
      return;
    }
    syncRequest.current?.abort();
    const controller = new AbortController();
    syncRequest.current = controller;
    const version = changeVersion.current;
    try {
      const query = new URLSearchParams({ resource: 'sync', workspaceKey: studentWorkspaceKey });
      const visibleStudent = section === 'chats' ? studentId : undefined;
      query.set('rosterVersion', await studentResourceVersion('roster', data));
      if (visibleStudent) {
        query.set('student', visibleStudent);
        if (selected) query.set('chat', selected);
        if (loadedStudentLists.has(visibleStudent)) query.set('conversationVersion', await studentResourceVersion('conversations', conversations));
        query.set('promptVersion', await studentResourceVersion('prompts', studentPrompts));
      }
      const result = await workspaceApi<StudentWorkspaceSync>(`/student-view?${query}`, { studentWorkspaceKey, signal: controller.signal });
      if (controller.signal.aborted || !studentCache.active()) return;
      acceptLifetime(result.lifetime);
      if (version !== changeVersion.current) { await refreshStudentView(true); return; }
      studentCache.remember('roster');
      if (result.roster) acceptStudentRoster(result.roster);
      if (visibleStudent) {
        studentCache.remember(`list:${visibleStudent}`);
        studentCache.remember('prompts');
        if (result.conversations) acceptStudentList(visibleStudent, result.conversations);
        if (result.prompts) acceptStudentPrompts(result.prompts);
      }
      const known = selected ? threadsRef.current[selected]?.conversation : undefined;
      if (selected && result.selected) {
        if (!known || known.updatedAt !== result.selected.updatedAt || known.messageCount !== result.selected.messageCount) {
          studentCache.invalidate(`thread:${selected}`);
          await loadThread();
        } else studentCache.remember(`thread:${selected}`);
      }
      setError('');
    } catch {
      if (!controller.signal.aborted && studentCache.active()) reportStudentRefreshFailure();
    } finally {
      if (syncRequest.current === controller) syncRequest.current = undefined;
    }
  }

  function reportStudentRefreshFailure() {
    if (studentCache.active()) setError('Could not refresh your workspace.');
  }

  function handleWorkspaceEvent(event: MessageEvent<string>) {
    let change: WorkspaceEvent;
    try { change = JSON.parse(event.data) as WorkspaceEvent; }
    catch { if (studentWorkspaceKey) void reconnectStudentView(); else void refresh(); return; }
    if (!change?.kind) return;
    if (!studentWorkspaceKey) {
      if (change.kind === 'lifetime' && lifecycleKey) acceptLifetime(change.lifetime);
      else if (change.kind === 'ended' && lifecycleKey) window.location.replace('/workspace/start?expired=1');
      else void refresh();
      return;
    }
    if (!studentCache.active() || (change.origin && change.origin === workspaceRequestOrigin())) return;
    changeVersion.current++;
    const visible = !document.hidden;
    switch (change.kind) {
      case 'thread': {
        studentCache.invalidate(`thread:${change.id}`);
        if (visible && section === 'chats' && selected === change.id) void loadThread();
        else {
          const owner = allConversations.find(item => item.id === change.id)?.studentId;
          if (owner) {
            studentCache.invalidate(`list:${owner}`);
            if (visible && section === 'chats' && studentId === owner) void loadStudentConversations(owner).catch(reportStudentRefreshFailure);
          }
        }
        break;
      }
      case 'conversation': acceptStudentConversation(change.conversation); break;
      case 'metadata': acceptMode(change.conversation); break;
      case 'roster':
        studentCache.invalidate('roster');
        if (change.removedStudentId) {
          studentCache.invalidate(`list:${change.removedStudentId}`);
          for (const item of allConversations) {
            if (item.studentId === change.removedStudentId) studentCache.invalidate(`thread:${item.id}`);
          }
        }
        if (visible) void loadStudentRoster().catch(reportStudentRefreshFailure);
        break;
      case 'sources':
        studentCache.invalidate('prompts');
        if (visible && section === 'chats') void loadStudentPrompts().catch(reportStudentRefreshFailure);
        break;
      case 'lifetime':
        studentCache.remember('lifetime');
        acceptLifetime(change.lifetime);
        break;
      case 'ended': closeStudentWorkspace(); break;
    }
  }

  const streamRoute = studentWorkspaceKey ? `/stream?workspaceKey=${encodeURIComponent(studentWorkspaceKey)}` : '/stream';
  useEventSource(data?.profile.displayName ? workspaceUrl(streamRoute, workspaceId) : null,
    handleWorkspaceEvent, studentWorkspaceKey ? reconnectStudentView : refresh, !studentWorkspaceKey || checkOnConnect, setConnection, Boolean(studentWorkspaceKey));

  const pendingTurn = thread?.messages.findLast(message => message.kind !== 'summary');
  const pendingDeadline = pendingTurn?.role === 'guest' && pendingTurn.replyRevision === thread?.conversation.revision
    ? pendingTurn.replyPendingUntil : undefined;
  useEffect(() => {
    if (!studentWorkspaceKey || section !== 'chats' || !selected || !pendingDeadline
      || thread?.conversation.mode !== 'ai' || connection === 'reconnecting') return;
    const deadline = Date.parse(pendingDeadline);
    if (deadline <= Date.now()) return;
    // A pending reply still has a recovery path if the event was missed or could not be published.
    const interval = setInterval(() => {
      if (document.hidden) return;
      studentCache.invalidate(`thread:${selected}`);
      void loadThread();
      if (Date.now() >= deadline) clearInterval(interval);
    }, 12000);
    return () => clearInterval(interval);
  }, [connection, loadThread, pendingDeadline, section, selected, studentCache, studentWorkspaceKey, thread?.conversation.mode]);

  useEffect(() => {
    if (connection !== 'reconnecting') return;
    const interval = setInterval(() => {
      if (document.hidden) return;
      if (!studentWorkspaceKey) { void refresh(); return; }
      if (section === 'chats' && selected) {
        studentCache.invalidate(`thread:${selected}`);
        void loadThread();
      }
    }, studentWorkspaceKey ? 15000 : 8000);
    return () => clearInterval(interval);
  }, [connection, loadThread, refresh, section, selected, studentCache, studentWorkspaceKey]);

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
    else if (studentId && (studentWorkspaceKey || studentId !== PRIMARY_STUDENT_ID)) search.set('student', studentId);
    if (id) search.set('chat', id);
    return `${path}?${search}`;
  }, [selected, staff, student?.id, workspaceId, studentWorkspaceKey]);

  function navigateStudentSection(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    const url = new URL(event.currentTarget.href);
    if (url.href !== window.location.href) window.history.pushState(null, '', url.pathname + url.search);
  }

  useEffect(() => {
    if (!visibleDraft?.confirmedId || chatParam === visibleDraft.confirmedId
      || newChatSelection.current !== visibleDraft.conversation.id || window.location.href !== visibleDraft.sourceUrl) return;
    // Keep the mounted composer through the transition from the local draft to the saved chat.
    window.history.replaceState(null, '', href('chats', visibleDraft.confirmedId));
  }, [visibleDraft, chatParam, href]);

  function chooseConversation(id: string) {
    if (studentWorkspaceKey && studentId) setSelectedChats(current => ({ ...current, [studentId]: id }));
    window.history.replaceState(null, '', href('chats', id));
  }

  function switchConversation(id: string) {
    if (id === openingChat?.conversation.id) return;
    newChatSelection.current = undefined;
    setNewChatDraft(undefined);
    chooseConversation(id);
  }

  function switchStudent(id: string) {
    const remembered = selectedChats[id];
    const conversation = allConversations.find(item => item.studentId === id && item.id === remembered)
      ?? allConversations.find(item => item.studentId === id);
    window.history.pushState(null, '', href(section, conversation?.id ?? remembered ?? null, false, id));
  }

  async function newConversation() {
    if (newChatLock.current || !student) return;
    const empty = !openingChat && conversations.find(conversation =>
      conversation.mode !== 'ended' && conversation.messageCount === 0 && !chatLocks.current.has(conversation.id));
    if (empty) {
      acceptThread({ conversation: empty, messages: [] });
      setThreadError('');
      switchConversation(empty.id);
      return;
    }
    const draft = openingChat ? { ...openingChat, error: undefined } : {
      sourceQuery: params.toString(),
      sourceUrl: window.location.href,
      conversation: {
        id: crypto.randomUUID(), studentId: student.id, title: UNTITLED_CHAT, mode: 'ai' as const,
        updatedAt: new Date().toISOString(), messageCount: 0, hasStudentMessage: false,
      },
    };
    const draftId = draft.conversation.id;
    newChatSelection.current = draftId;
    setNewChatDraft(draft);
    newChatLock.current = true;
    setCreating(true);
    setError('');
    try {
      const { id, conversation } = await workspaceApi<{ id: string; conversation?: WorkspaceConversation }>('/conversations', {
        method: 'POST', studentWorkspaceKey, body: { studentId: student.id },
      });
      if (!conversation) throw new Error('Could not confirm the new chat.');
      if (studentWorkspaceKey && !studentCache.active()) return;
      dataRequest.current?.abort();
      if (studentWorkspaceKey) acceptStudentConversation(conversation);
      else setData(current => current ? { ...current, conversations: [
        conversation, ...current.conversations.filter(item => item.id !== conversation.id),
      ] } : current);
      acceptThread({ conversation, messages: [] });
      setThreadError('');
      if (chatDrafts.current[draftId] !== undefined) {
        chatDrafts.current[id] = chatDrafts.current[draftId];
        delete chatDrafts.current[draftId];
      }
      if (newChatSelection.current === draftId) {
        setNewChatDraft({ ...draft, confirmedId: id });
      }
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Could not open a conversation.';
      if (newChatSelection.current === draftId) setNewChatDraft({ ...draft, error: message });
    } finally {
      newChatLock.current = false;
      setCreating(false);
    }
  }

  const staffChat = displayedThread?.conversation ?? allConversations.find(({ id }) => id === displayedId);
  const staffChatId = staffChat && isStaffConversation(staffChat) ? staffChat.id : null;
  const staffHref = href('chats', staffChatId, true);
  const hasLoadedList = Boolean(!studentWorkspaceKey || studentId && loadedStudentLists.has(studentId));
  const studentHref = href('chats', selected ?? (studentWorkspaceKey && !hasLoadedList ? preferredChat : null),
    false, staff ? selectedStudentId ?? student?.id : student?.id);
  const hasData = Boolean(data?.profile.displayName);
  const displayedConversations = openingChat ? [openingChat.conversation, ...conversations] : conversations;
  const sessions = displayedConversations.map(({ id, studentId, title, mode, updatedAt, preview }) => ({
    id, title, mode, preview, studentName: staff ? studentById.get(studentId)?.name : undefined,
    createdAt: updatedAt, lastActiveAt: updatedAt,
  })).sort((a, b) => Number(b.mode === 'requested') - Number(a.mode === 'requested'));
  const sessionControl = data && !workspaceId && <WorkspaceLifetime lifetime={data.lifetime} onUpdate={acceptLifetime}
    workspaceKey={lifecycleKey} studentWorkspaceKey={studentWorkspaceKey} clientDeadline={clientDeadline} onExpire={studentWorkspaceKey ? expireStudentView : undefined}
    onEnded={studentWorkspaceKey ? endStudentView : undefined} onUnconfirmed={studentWorkspaceKey ? verifyStudentLifetime : undefined} />;

  if (studentWorkspaceKey && (checkingLifetime || !studentCache.active())) return <RouteLoading fullPage>Checking your workspace…</RouteLoading>;
  if (lifetimeCheckError) return <main className="workspace-gate">
    <section className="workspace-card workspace-gate-card" aria-labelledby="workspace-check-title">
      <h1 id="workspace-check-title">Could not verify your workspace</h1>
      <button type="button" className="desk-primary" onClick={expireStudentView}>Try again</button>
    </section>
  </main>;
  if (!staff && !data && !error) return <RouteLoading fullPage>Loading workspace…</RouteLoading>;

  return (
    <DeskShell staff={staff}
      sidebar={section === 'chats' && <ChatSidebar sessions={sessions} sessionId={displayedId} name={staff ? data?.profile.displayName : student?.name}
        loading={(!data || !hasLoadedList) && !error} newChatDisabled={creating || !hasLoadedList}
        staff={staff} onNewChat={staff ? undefined : () => void newConversation()} onSwitchSession={switchConversation} />}
      navigation={<DeskNavigation home={workspaceId ? '/admin' : '/'} label={staff ? 'Staff workspace navigation' : undefined}
        workspaceSections={{
          collapseOnMobile: staff,
          waiting: staff ? sessions.filter(session => session.mode === 'requested').length : undefined,
        }}
        links={staff
          ? sections.map(([id, label]) => ({ href: href(id), label, current: section === id }))
          : [
            { href: studentHref, label: 'Chat', current: section === 'chats', onClick: studentWorkspaceKey ? navigateStudentSection : undefined },
            { href: href('profile', selected ?? (studentWorkspaceKey && !hasLoadedList ? preferredChat : null)), label: 'Profile',
              current: section === 'profile', onClick: studentWorkspaceKey ? navigateStudentSection : undefined },
          ]}
        viewSwitch={workspaceId ? undefined : staff
          ? { href: studentHref, label: 'Student view', accessibleLabel: 'Switch to student view' }
          : { href: staffHref, label: 'Staff view', accessibleLabel: 'Switch to staff view' }}
        sessionControl={sessionControl}
        actions={workspaceId ? <WorkspaceSwitcher selected={workspaceId} /> : !staff && student && students.length > 1 && (
          <label className="desk-student-switch">
            <span className="sr-only">Demo student</span>
            <select value={student.id} disabled={creating} onChange={event => switchStudent(event.target.value)}>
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
      {studentWorkspaceKey && section === 'chats' && displayedThread && threadError && <p className="workspace-error" role="alert">
        {threadError} <PendingButton className="workspace-button" pending={refreshAction === 'thread'} pendingLabel="Retrying…"
          onClick={() => void refreshFromButton('thread')}>Retry</PendingButton></p>}
      {data && section === 'chats' && (!hasLoadedList && !error ? <RouteLoading>Loading conversations…</RouteLoading> : !displayedId
        ? <p className="workspace-inbox-empty">{staff ? 'Student messages and staff requests will appear here.' : 'Start a new chat for this student.'}</p>
        : displayedThread?.conversation.id === displayedId
          ? <WorkspaceChat key={`${staff}-${visibleDraft?.conversation.id ?? displayedId}`} thread={displayedThread} staff={staff} starterQuestions={starterQuestions} workspaceId={workspaceId} assistToken={assistToken} readOnly={readOnly}
            studentWorkspaceKey={studentWorkspaceKey}
            staffHref={staffHref} studentName={selectedStudentId ? studentById.get(selectedStudentId)?.name : undefined}
            state={{ ...(chatStates[displayedId] ?? emptyChatState), draft: chatDrafts.current[displayedId] ?? '' }}
            onDraft={recordDraft} lock={chatLocks.current} programOfInterest={staff ? undefined : student?.program}
            scrollPositions={staff ? undefined : scrollPositions.current}
            openingChat={openingChat ? { error: openingChat.error, retry: () => void newConversation() } : undefined}
            update={change => {
              if (studentWorkspaceKey && !studentCache.active()) return;
              setChatStates(current => ({ ...current, [displayedId]: { ...(current[displayedId] ?? emptyChatState), ...change } }));
            }} onThread={acceptThread} onMode={acceptMode} />
          : threadError
          ? <section className="workspace-card"><p role="alert">{threadError}</p>
            <PendingButton className="workspace-button" disabled={Boolean(refreshAction)} pending={refreshAction === 'thread'}
              pendingLabel="Retrying…" onClick={() => void refreshFromButton('thread')}>Retry</PendingButton></section>
          : <RouteLoading>Loading conversation…</RouteLoading>)}
      {data && student && section === 'profile' && <WorkspacePage title="Student profile" narrow>
        <WorkspaceStudentProfile student={student} studentWorkspaceKey={studentWorkspaceKey} onSave={acceptStudentProfile} />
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
