'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { ChatSidebar } from '@/app/chat/components/ChatSidebar';
import { DeskNavigation } from '@/app/components/DeskNavigation';
import { DeskShell } from '@/app/components/DeskShell';
import type { MessageJump, MessageScrollPositions } from '@/app/chat/components/use-message-scroll';
import { UNTITLED_CHAT } from '@/lib/chat-title';
import { useEventSource } from '@/lib/use-event-source';
import { UUID_RE } from '@/lib/uuid';
import { isStaffConversation } from '@/lib/workspace/contracts';
import type { StudentWorkspaceSeed, WorkspaceConversation, WorkspaceConversationUpdate, WorkspaceData, WorkspaceEvent, WorkspaceLifetimeData, WorkspaceMessageMatch, WorkspaceRoster, WorkspaceStudent, WorkspaceThread } from '@/lib/workspace/contracts';
import { studentResourceVersion, type StudentWorkspaceSync } from '@/lib/workspace/student-sync';
import { WorkspaceRequestError, workspaceApi, workspaceInvalidatedEvent, workspaceRequestOrigin, workspaceUrl } from './client-api';
import { createStudentReadCache, studentRosterFreshMs, studentThreadFreshMs } from './student-read-cache';
import { clearStudentSnapshot, storeStudentSnapshot, type StudentWorkspaceSnapshot } from './student-snapshot';
import { isOlderSnapshot, mergeConversationSnapshot, mergeWorkspaceThreadChanges, workspaceThreadCursor } from './student-thread';
import { watchWorkspaceLifecycle } from './workspace-lifecycle';
import { WorkspaceStudentProfile } from './workspace-student-profile';
import { WorkspaceLifetime } from './workspace-lifetime';
import { WorkspacePage } from './workspace-page';
import { WorkspaceChat } from './workspace-chat';
import { emptyChatState, type ChatState } from './workspace-chat-state';
import { staffWorkspaceHref, studentWorkspaceHref } from './workspace-navigation';
import { StudentEntryShell } from './student-entry-shell';
import { StudentSectionLoading, WorkspaceChatLoading } from './workspace-view-loading';
import { WorkspaceFeedback, WorkspaceRetryFeedback } from './workspace-feedback';
import { clearStaffSnapshot } from './staff/staff-snapshot';

type NewChatDraft = {
  conversation: WorkspaceConversation;
  sourceQuery: string;
  sourceUrl: string;
  confirmedId?: string;
  error?: string;
};

export function WorkspacePortal({ studentSeed, studentSnapshot, checkOnConnect = false }: {
  studentSeed: StudentWorkspaceSeed; studentSnapshot: StudentWorkspaceSnapshot; checkOnConnect?: boolean;
}) {
  const params = useSearchParams();
  const chatParam = params.get('chat');
  const chatId = chatParam && UUID_RE.test(chatParam) ? chatParam.toLowerCase() : null;
  const section = params.get('view') === 'profile' ? 'profile' : 'chats';
  const studentWorkspaceKey = studentSeed.workspaceKey;
  const [data, setData] = useState<WorkspaceData | null>(() => ({
    ...studentSeed.roster, lifetime: studentSeed.lifetime, sources: [], conversations: studentSeed.chat?.conversations ?? [],
  }));
  const [studentCache] = useState(() => createStudentReadCache([
    'roster', 'lifetime', ...(studentSeed.chat ? [`list:${studentSeed.studentId}`, 'prompts'] : []),
    ...Object.keys(studentSnapshot.threads).map(id => `thread:${id}`),
  ], Date.now, studentSnapshot.readAt));
  const [loadedStudentLists, setLoadedStudentLists] = useState(() => new Set(studentSeed?.chat ? [studentSeed.studentId] : []));
  const [studentPrompts, setStudentPrompts] = useState(studentSeed?.chat?.prompts ?? []);
  const changeVersion = useRef(0);
  const syncRequest = useRef<AbortController>();
  const [checkingLifetime, setCheckingLifetime] = useState(false);
  const [lifetimeCheckError, setLifetimeCheckError] = useState(false);
  const lifetimeCheck = useRef<Promise<void>>();
  const requireLifetimeCheck = useRef(false);
  const [selectedChats, setSelectedChats] = useState<Record<string, string>>(() => studentSnapshot?.selectedChats ?? {});
  const allConversations = data ? [...data.conversations].sort((a, b) =>
    Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id)) : [];
  const students = data?.students ?? [];
  const studentById = new Map(students.map(student => [student.id, student]));
  const studentParam = params.get('student');
  const linkedConversation = allConversations.find(({ id }) => id === chatId);
  const student = (studentParam ? studentById.get(studentParam) : undefined)
    ?? (linkedConversation ? studentById.get(linkedConversation.studentId) : undefined)
    ?? (chatId ? studentById.get(studentSeed.studentId) : undefined)
    ?? data?.student
    ?? students[0];
  const studentId = student?.id;
  const conversations = allConversations.filter(conversation => conversation.studentId === student?.id);
  const preferredChat = chatId ?? (studentId ? selectedChats[studentId] ?? null : null);
  const selected = conversations.some(({ id }) => id === preferredChat) ? preferredChat : conversations[0]?.id ?? null;
  const selectedStudentId = allConversations.find(({ id }) => id === selected)?.studentId;
  const [threads, setThreads] = useState(studentSnapshot.threads);
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  const chatDrafts = useRef<Record<string, string>>({});
  const scrollPositions = useRef<MessageScrollPositions>(new Map());
  const recordDraft = useCallback((id: string, draft: string) => {
    if (!studentWorkspaceKey || studentCache.active()) chatDrafts.current[id] = draft;
  }, [studentCache, studentWorkspaceKey]);
  const [chatStates, setChatStates] = useState<Record<string, ChatState>>({});
  const [messageJump, setMessageJump] = useState<MessageJump & { chatId: string }>();
  const chatLocks = useRef(new Set<string>());
  const thread = selected ? threads[selected] : undefined;
  const [newChatDraft, setNewChatDraft] = useState<NewChatDraft>();
  const newChatSelection = useRef<string>();
  const visibleDraft = section === 'chats' && newChatDraft
    && newChatDraft.conversation.studentId === student?.id
    && (newChatDraft.sourceQuery === params.toString() || newChatDraft.confirmedId === selected) ? newChatDraft : undefined;
  const openingChat = visibleDraft && !visibleDraft.confirmedId ? visibleDraft : undefined;
  const displayedThread = openingChat ? { conversation: openingChat.conversation, messages: [] }
    : visibleDraft?.confirmedId ? threads[visibleDraft.confirmedId] : thread;
  const displayedId = displayedThread?.conversation.id ?? selected;
  const [error, setError] = useState('');
  const [threadError, setThreadError] = useState('');
  const [failedChatLists, setFailedChatLists] = useState<Set<string>>(() => new Set());
  const [creating, setCreating] = useState(false);
  const [refreshAction, setRefreshAction] = useState<'workspace' | 'thread' | 'chat-list'>();
  const newChatLock = useRef(false);
  const [connection, setConnection] = useState<'live' | 'reconnecting' | 'connecting'>('connecting');
  const lifetime = data?.lifetime;
  const clientDeadline = useMemo(() => {
    if (!studentWorkspaceKey || !lifetime) return undefined;
    const expiresAt = Date.parse(lifetime.expiresAt);
    return lifetime.serverNow ? Date.now() + Math.max(0, expiresAt - Date.parse(lifetime.serverNow)) : expiresAt;
  }, [lifetime, studentWorkspaceKey]);

  useEffect(() => () => { studentCache.abortReads(); syncRequest.current?.abort(); }, [studentCache]);

  useEffect(() => {
    if (section !== 'chats' || !studentId || !selected || !studentCache.active()) return;
    setSelectedChats(current => current[studentId] === selected ? current : { ...current, [studentId]: selected });
  }, [section, selected, studentCache, studentId]);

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
    clearStaffSnapshot(studentWorkspaceKey);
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

  const lifecycleKey = studentWorkspaceKey;
  useEffect(() => {
    if (!lifecycleKey) return;
    return watchWorkspaceLifecycle(notice => {
      if (!notice) return;
      if (notice.kind === 'started' && notice.workspaceKey !== lifecycleKey) {
        closeStudentWorkspace(false);
        window.location.replace('/workspace');
        return;
      }
      if (notice.workspaceKey !== lifecycleKey) return;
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

  const markChatListFailure = useCallback((id: string, failed: boolean) => {
    setFailedChatLists(current => {
      if (current.has(id) === failed) return current;
      const next = new Set(current);
      if (failed) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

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
    markChatListFailure(id, false);
  }, [markChatListFailure]);

  const loadStudentConversations = useCallback((id: string) => {
    return studentCache.read(`list:${id}`, studentThreadFreshMs,
      signal => readStudentResource<WorkspaceConversation[]>('conversations', signal, id), list => acceptStudentList(id, list))
      .catch(() => { if (studentCache.active()) markChatListFailure(id, true); });
  }, [acceptStudentList, markChatListFailure, readStudentResource, studentCache]);

  const acceptStudentPrompts = useCallback((prompts: string[]) => {
    changeVersion.current++;
    setStudentPrompts(prompts);
  }, []);

  const loadStudentPrompts = useCallback(() => studentCache.read('prompts', studentRosterFreshMs,
    signal => readStudentResource<string[]>('prompts', signal), acceptStudentPrompts,
  ), [acceptStudentPrompts, readStudentResource, studentCache]);

  const acceptThread = useCallback(function accept(incoming: WorkspaceThread) {
    const id = incoming.conversation.id;
    if (studentWorkspaceKey) {
      if (!studentCache.active()) return;
      changeVersion.current++;
      if (!mergeWorkspaceThreadChanges(incoming, threadsRef.current[id])) {
        studentCache.invalidate(`thread:${id}`);
        void workspaceApi<WorkspaceThread>(`/conversations/${id}`, { studentWorkspaceKey }).then(accept)
          .catch(() => { if (studentCache.active()) setThreadError('Could not refresh the chat.'); });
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
        void loadStudentConversations(studentId);
      }
      setThreadError(threadsRef.current[selected] ? 'Couldn’t refresh the chat. Showing the last loaded messages.'
        : failure instanceof Error ? failure.message : 'Could not load the chat.');
    }
  }, [selected, section, acceptThread, loadStudentConversations, studentCache, studentId, studentWorkspaceKey]);

  const loadStudentChatList = useCallback((id: string) => {
    return studentCache.read(`list:${id}`, studentThreadFreshMs, signal => {
      const query = new URLSearchParams({ resource: 'chat', workspaceKey: studentWorkspaceKey ?? '', student: id });
      if (preferredChat) query.set('chat', preferredChat);
      return workspaceApi<{ conversations: WorkspaceConversation[]; thread?: WorkspaceThread }>(
        `/student-view?${query}`, { studentWorkspaceKey, signal });
    }, result => {
      acceptStudentList(id, result.conversations);
      if (result.thread) acceptThread(result.thread);
    });
  }, [acceptStudentList, acceptThread, preferredChat, studentCache, studentWorkspaceKey]);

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
      await Promise.all(neededChatList ? [loadStudentRoster(), loadStudentChatList(visibleChat), loadStudentPrompts()] : [
        loadStudentRoster(),
        visibleChat && loadStudentConversations(visibleChat),
        visibleChat && loadStudentPrompts(),
        visibleChat && loadThread(),
      ]);
      if (studentCache.active()) setError('');
    } catch {
      if (studentCache.active()) setError('Couldn’t refresh. Showing the last loaded data.');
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
      if (action === 'chat-list' && studentId) {
        studentCache.invalidate(`list:${studentId}`);
        await loadStudentConversations(studentId);
      } else if (action === 'thread') {
        if (selected) studentCache.invalidate(`thread:${selected}`);
        await loadThread();
      } else if (action === 'workspace') await refreshStudentView(true);
    } finally {
      setRefreshAction(undefined);
    }
  }

  async function reconnectStudentView() {
    if (!studentWorkspaceKey || !data || !studentCache.active()) return;
    studentCache.invalidateAll();
    if (document.hidden) return;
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
        else markChatListFailure(visibleStudent, false);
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
    if (studentCache.active()) setError('Couldn’t refresh. Showing the last loaded data.');
  }

  function handleWorkspaceEvent(event: MessageEvent<string>) {
    let change: WorkspaceEvent;
    try { change = JSON.parse(event.data) as WorkspaceEvent; }
    catch { void reconnectStudentView(); return; }
    if (!change?.kind) return;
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
            if (visible && section === 'chats' && studentId === owner) void loadStudentConversations(owner);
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
      case 'organization':
        studentCache.fence('roster');
        setData(current => current ? { ...current, profile: { ...current.profile, displayName: change.displayName } } : current);
        break;
      case 'lifetime':
        studentCache.remember('lifetime');
        acceptLifetime(change.lifetime);
        break;
      case 'ended': closeStudentWorkspace(); break;
    }
  }

  const streamRoute = `/stream?workspaceKey=${encodeURIComponent(studentWorkspaceKey)}`;
  useEventSource(data?.profile.displayName ? workspaceUrl(streamRoute) : null,
    handleWorkspaceEvent, reconnectStudentView, checkOnConnect, setConnection, true);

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
      if (section === 'chats' && selected) {
        studentCache.invalidate(`thread:${selected}`);
        void loadThread();
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [connection, loadThread, section, selected, studentCache]);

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
    window.history.replaceState(null, '', studentWorkspaceHref('chats', { student: studentId, chat: visibleDraft.confirmedId }));
  }, [visibleDraft, chatParam, studentId]);

  function chooseConversation(id: string) {
    if (studentWorkspaceKey && studentId) setSelectedChats(current => ({ ...current, [studentId]: id }));
    window.history.replaceState(null, '', studentWorkspaceHref('chats', { student: studentId, chat: id }));
  }

  const searchMessages = useCallback((query: string, signal: AbortSignal) => {
    const params = new URLSearchParams({ resource: 'search', workspaceKey: studentWorkspaceKey, q: query });
    if (studentId) params.set('student', studentId);
    return workspaceApi<WorkspaceMessageMatch[]>(`/student-view?${params}`, { studentWorkspaceKey, signal });
  }, [studentId, studentWorkspaceKey]);

  function switchConversation(id: string, messageId?: string) {
    if (id === openingChat?.conversation.id) return;
    setMessageJump(messageId ? { chatId: id, messageId, onReached: () => setMessageJump(undefined) } : undefined);
    if (messageId && !threads[id]?.messages.some(message => message.id === messageId)) {
      studentCache.invalidate(`thread:${id}`);
      if (id === selected) void loadThread();
    }
    newChatSelection.current = undefined;
    setNewChatDraft(undefined);
    chooseConversation(id);
  }

  function switchStudent(id: string) {
    setMessageJump(undefined);
    const remembered = selectedChats[id];
    const conversation = allConversations.find(item => item.studentId === id && item.id === remembered)
      ?? allConversations.find(item => item.studentId === id);
    window.history.pushState(null, '', studentWorkspaceHref(section, { student: id, chat: conversation?.id ?? remembered }));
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
      acceptStudentConversation(conversation);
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
      const message = failure instanceof Error ? failure.message : 'Could not open the chat.';
      if (newChatSelection.current === draftId) setNewChatDraft({ ...draft, error: message });
    } finally {
      newChatLock.current = false;
      setCreating(false);
    }
  }

  const staffChat = displayedThread?.conversation ?? allConversations.find(({ id }) => id === displayedId);
  const staffChatId = staffChat && isStaffConversation(staffChat) ? staffChat.id : null;
  const staffHref = staffWorkspaceHref('chats', {
    chat: staffChatId,
    studentReturn: studentId ? { student: studentId, chat: selected ?? preferredChat } : undefined,
  });
  const hasLoadedList = Boolean(!studentWorkspaceKey || studentId && loadedStudentLists.has(studentId));
  const studentHref = studentWorkspaceHref('chats', {
    student: studentId, chat: selected ?? (studentWorkspaceKey && !hasLoadedList ? preferredChat : null),
  });
  const displayedConversations = openingChat ? [openingChat.conversation, ...conversations] : conversations;
  const sessions = displayedConversations.map(({ id, title, mode, updatedAt, preview }) => ({
    id, title, mode, preview,
    createdAt: updatedAt, lastActiveAt: updatedAt,
  })).sort((a, b) => Number(b.mode === 'requested') - Number(a.mode === 'requested'));
  const sessionControl = data && <WorkspaceLifetime lifetime={data.lifetime} onUpdate={acceptLifetime}
    workspaceKey={lifecycleKey} studentWorkspaceKey={studentWorkspaceKey} clientDeadline={clientDeadline} onExpire={studentWorkspaceKey ? expireStudentView : undefined}
    onEnded={studentWorkspaceKey ? endStudentView : undefined} onUnconfirmed={studentWorkspaceKey ? verifyStudentLifetime : undefined} />;

  if (checkingLifetime || !studentCache.active() || lifetimeCheckError) {
    const profile = section === 'profile';
    return <StudentEntryShell profile={profile} student={studentParam ?? undefined} chat={chatId}>
      <StudentSectionLoading profile={profile} checking error={lifetimeCheckError && !checkingLifetime ? <WorkspaceFeedback message="Couldn’t verify your workspace.">
        <button type="button" className="workspace-button" onClick={expireStudentView}>Try again</button>
      </WorkspaceFeedback> : undefined} />
    </StudentEntryShell>;
  }

  const workspaceFeedback = error && <WorkspaceRetryFeedback message={error} disabled={Boolean(refreshAction)}
    retrying={refreshAction === 'workspace'} onRetry={() => void refreshFromButton('workspace')} />;
  const threadFeedback = threadError && <WorkspaceRetryFeedback message={threadError} disabled={Boolean(refreshAction)}
    retrying={refreshAction === 'thread'} onRetry={() => void refreshFromButton('thread')} />;
  const chatListFeedback = section === 'chats' && studentId && failedChatLists.has(studentId) &&
    <WorkspaceRetryFeedback message="Could not refresh your chats." disabled={Boolean(refreshAction)}
      retrying={refreshAction === 'chat-list'} onRetry={() => void refreshFromButton('chat-list')} />;
  const viewFeedback = ((section === 'profile' || hasLoadedList) && workspaceFeedback) || chatListFeedback;

  return (
    <DeskShell staff={false}
      sidebar={section === 'chats' && <ChatSidebar key={`${studentWorkspaceKey}:${studentId}`} sessions={sessions} sessionId={displayedId} name={student?.name}
        loading={!data || !hasLoadedList} showLoadingStatus={false} newChatDisabled={creating || !hasLoadedList}
        onNewChat={() => void newConversation()} onSearchMessages={searchMessages} onSwitchSession={switchConversation} />}
      navigation={<DeskNavigation home="/" workspaceSections={{ collapseOnMobile: false }}
        links={[
          { href: studentHref, label: 'Chat', current: section === 'chats', onClick: navigateStudentSection },
          { href: studentWorkspaceHref('profile', { student: studentId }), label: 'Profile',
            current: section === 'profile', onClick: navigateStudentSection },
        ]}
        viewSwitch={{ href: staffHref, label: 'Staff view', accessibleLabel: 'Switch to staff view' }}
        sessionControl={sessionControl}
        actions={student && students.length > 1 && (
          <label className="desk-student-switch">
            <span className="sr-only">Demo student</span>
            <select value={student.id} disabled={creating} onChange={event => switchStudent(event.target.value)}>
              {students.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        )} />}
    >
      {data && viewFeedback && <div className="workspace-view-feedback">{viewFeedback}</div>}
      {!data && <StudentSectionLoading profile={section === 'profile'} error={workspaceFeedback || undefined} />}
      {data && section === 'chats' && (!hasLoadedList ? <WorkspaceChatLoading title="Chat" error={workspaceFeedback || undefined} /> : !displayedId
        ? <p className="workspace-inbox-empty">Start a new chat for this student.</p>
        : displayedThread && displayedThread.conversation.id === displayedId
          ? <WorkspaceChat key={visibleDraft?.conversation.id ?? displayedId} thread={displayedThread} staff={false} starterQuestions={studentPrompts} readOnly={false}
            studentWorkspaceKey={studentWorkspaceKey}
            staffHref={staffHref} studentName={selectedStudentId ? studentById.get(selectedStudentId)?.name : undefined}
            state={{ ...(chatStates[displayedId] ?? emptyChatState), draft: chatDrafts.current[displayedId] ?? '' }}
            onDraft={recordDraft} lock={chatLocks.current} programOfInterest={student?.program}
            refreshFeedback={threadFeedback}
            scrollPositions={scrollPositions.current}
            messageJump={messageJump?.chatId === displayedId ? messageJump : undefined}
            openingChat={openingChat ? { error: openingChat.error, retry: () => void newConversation() } : undefined}
            update={change => {
              if (studentWorkspaceKey && !studentCache.active()) return;
              setChatStates(current => ({ ...current, [displayedId]: { ...(current[displayedId] ?? emptyChatState), ...change } }));
            }} onThread={acceptThread} onMode={acceptMode} />
          : <WorkspaceChatLoading title={conversations.find(item => item.id === displayedId)?.title ?? 'Chat'} error={threadFeedback || undefined}>
            Loading chat…
          </WorkspaceChatLoading>)}
      {data && student && section === 'profile' && <WorkspacePage title="Student profile" narrow>
        <WorkspaceStudentProfile student={student} studentWorkspaceKey={studentWorkspaceKey} onSave={acceptStudentProfile} />
      </WorkspacePage>}
    </DeskShell>
  );
}
