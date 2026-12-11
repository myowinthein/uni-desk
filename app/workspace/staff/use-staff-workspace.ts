'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { isStaffConversation } from '@/lib/workspace/contracts';
import type { WorkspaceConversation, WorkspaceConversationUpdate, WorkspaceEvent, WorkspaceLifetimeData, WorkspaceThread } from '@/lib/workspace/contracts';
import type { StaffPanels, StaffSection, StaffWorkspaceHeader, StaffWorkspaceStart } from '@/lib/workspace/staff-contracts';
import { useEventSource } from '@/lib/use-event-source';
import { workspaceApi, workspaceInvalidatedEvent, workspaceRequestOrigin, WorkspaceRequestError, workspaceUrl, type WorkspaceRequestScope } from '../client-api';
import { createStudentReadCache } from '../student-read-cache';
import { mergeConversationSnapshot, mergeWorkspaceThreadChanges, workspaceThreadCursor } from '../student-thread';
import { clearStudentSnapshot, invalidateStudentSnapshotPrompts } from '../student-snapshot';
import { watchWorkspaceLifecycle } from '../workspace-lifecycle';
import { clearStaffSnapshot, restoreStaffSnapshot, storeStaffSnapshot } from './staff-snapshot';

const panelFreshMs: Record<StaffSection, number> = { dashboard: 30_000, chats: 20_000, students: 60_000, sources: 60_000, settings: 60_000 };

export function useStaffWorkspace(scope: WorkspaceRequestScope, section: StaffSection, preferredChat: string | null,
  verifiedLifetime?: WorkspaceLifetimeData) {
  const { workspaceKey, workspaceId } = scope;
  const [cache] = useState(createStudentReadCache);
  const [cacheStatus, setCacheStatus] = useState<'waiting' | 'ready' | 'restored'>(workspaceKey && verifiedLifetime ? 'waiting' : 'ready');
  const inboxRef = useRef<StaffPanels['chats']>();
  const [header, setHeader] = useState<StaffWorkspaceHeader>();
  const [panels, setPanels] = useState<Partial<StaffPanels>>({});
  const [threads, setThreads] = useState<Record<string, WorkspaceThread>>({});
  const threadRef = useRef(threads);
  const [error, setError] = useState('');
  const [headerError, setHeaderError] = useState('');
  const [threadError, setThreadError] = useState('');
  const [refreshing, setRefreshing] = useState<'workspace' | 'settings' | 'header'>();
  const [connection, setConnection] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');
  const chats = panels.chats?.conversations;
  const waiting = chats?.filter(item => item.mode === 'requested').sort((a, b) =>
    (a.requestedAt ?? a.updatedAt).localeCompare(b.requestedAt ?? b.updatedAt));
  const row = chats?.find(item => item.id === preferredChat) ?? waiting?.[0] ?? chats?.[0];
  const selected = row?.id;
  const dashboardTimer = useRef<ReturnType<typeof setTimeout>>();
  const currentSection = useRef(section);
  currentSection.current = section;
  const end = useCallback((navigate = true) => {
    if (!cache.active()) return;
    cache.close();
    if (workspaceKey) {
      clearStaffSnapshot(workspaceKey);
      clearStudentSnapshot(workspaceKey);
    }
    clearTimeout(dashboardTimer.current);
    setPanels({});
    setThreads({});
    setHeader(undefined);
    threadRef.current = {};
    inboxRef.current = undefined;
    if (navigate) window.location.replace(workspaceId ? '/admin' : '/workspace/start?expired=1');
  }, [cache, workspaceId, workspaceKey]);

  useEffect(() => {
    if (cacheStatus !== 'waiting' || !workspaceKey || !verifiedLifetime) return;
    const saved = restoreStaffSnapshot(workspaceKey);
    if (!saved) { setCacheStatus('ready'); return; }
    // Show the saved view while fetching current data for each section as it opens.
    inboxRef.current = saved.panels.chats;
    threadRef.current = saved.threads;
    setHeader({ ...saved.header, lifetime: { ...saved.header.lifetime, ...verifiedLifetime } });
    setPanels(saved.panels);
    setThreads(saved.threads);
    setCacheStatus('restored');
  }, [cacheStatus, verifiedLifetime, workspaceKey]);

  useEffect(() => {
    if (!workspaceKey || !verifiedLifetime || !header || !cache.active()) return;
    storeStaffSnapshot({ header, panels, threads }, selected);
  }, [cache, header, panels, selected, threads, verifiedLifetime, workspaceKey]);

  useEffect(() => {
    function invalidated(event: Event) {
      if ((event as CustomEvent<string>).detail === workspaceKey) end();
    }
    window.addEventListener(workspaceInvalidatedEvent, invalidated);
    const unwatch = watchWorkspaceLifecycle(notice => {
      if (!workspaceKey || !notice) return;
      if (notice.workspaceKey === workspaceKey && notice.kind === 'extended') {
        patchLifetime(notice.lifetime);
      } else if ((notice.kind === 'ended' && notice.workspaceKey === workspaceKey)
        || (notice.kind === 'started' && notice.workspaceKey !== workspaceKey)) end();
    });
    return () => {
      window.removeEventListener(workspaceInvalidatedEvent, invalidated);
      unwatch();
      cache.abortReads();
      clearTimeout(dashboardTimer.current);
    };
  }, [cache, end, workspaceKey]);

  const setPanel = useCallback(<T extends StaffSection,>(view: T, value: StaffPanels[T]) => {
    if (view === 'chats') inboxRef.current = value as StaffPanels['chats'];
    setPanels(current => ({ ...current, [view]: value }));
  }, []);

  const patchPanel = useCallback(<T extends StaffSection,>(view: T, update: (value: StaffPanels[T]) => StaffPanels[T]) => {
    if (!cache.active()) return;
    cache.fence(view);
    setPanels(current => {
      const value = current[view];
      return value ? { ...current, [view]: update(value) } : current;
    });
  }, [cache]);

  const loadPanel = useCallback(<T extends StaffSection,>(view: T, force = false) => {
    if (force) {
      cache.invalidate(view);
      if (view === 'sources') invalidateStudentSnapshotPrompts(workspaceKey ?? workspaceId);
    }
    return cache.read(view, panelFreshMs[view], signal =>
      workspaceApi<StaffPanels[T]>(`/staff-view?resource=panel&view=${view}`, { workspaceKey, workspaceId, signal }),
    value => {
      setPanel(view, value);
      if (currentSection.current === view) setError('');
    });
  }, [cache, setPanel, workspaceId, workspaceKey]);

  const loadHeader = useCallback((force = false) => {
    if (force) cache.invalidate('header');
    return cache.read('header', 20_000, signal =>
      workspaceApi<StaffWorkspaceHeader>('/staff-view?resource=header', { workspaceKey, workspaceId, signal }),
    value => { setHeader(value); setHeaderError(''); }).catch(failure => {
      if (failure instanceof WorkspaceRequestError && [401, 404].includes(failure.status)) end();
      else setHeaderError(failure instanceof Error ? failure.message : 'Couldn’t refresh the workspace.');
    });
  }, [cache, end, workspaceId, workspaceKey]);

  const reportError = useCallback((failure: unknown) => {
    if (!cache.active()) return;
    if (failure instanceof WorkspaceRequestError && [401, 404].includes(failure.status)) end();
    else setError(failure instanceof Error ? failure.message : 'Couldn’t load Staff view.');
  }, [cache, end]);

  const initialized = Boolean(header);
  const needsInitial = !initialized && section !== 'settings';
  const loadSection = useCallback(async (force = false) => {
    if (!needsInitial) return loadPanel(section, force);
    if (force) cache.invalidate(section);
    return cache.read(section, panelFreshMs[section], signal =>
      workspaceApi<StaffWorkspaceStart<typeof section>>(`/staff-view?resource=initial&view=${section}`, { workspaceKey, workspaceId, signal }),
    value => {
      setHeader(current => current ?? value.header);
      setHeaderError('');
      setPanel(section, value.panel);
      if (currentSection.current === section) setError('');
    });
  }, [cache, needsInitial, loadPanel, section, setPanel, workspaceId, workspaceKey]);

  useEffect(() => {
    if (cacheStatus === 'waiting') return;
    setError('');
    void loadSection().catch(reportError);
  }, [cacheStatus, loadSection, reportError]);

  useEffect(() => {
    if (cacheStatus === 'ready' && section === 'settings' && !initialized) void loadHeader();
  }, [cacheStatus, initialized, loadHeader, section]);

  useEffect(() => {
    if (cacheStatus === 'restored') void loadHeader();
  }, [cacheStatus, loadHeader]);

  const patchRow = useCallback((value: WorkspaceConversation) => {
    patchPanel('chats', inbox => {
      const existing = inbox.conversations.find(item => item.id === value.id);
      const next = mergeConversationSnapshot(value, existing);
      return { ...inbox, conversations: isStaffConversation(next)
        ? [next, ...inbox.conversations.filter(item => item.id !== next.id)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        : inbox.conversations.filter(item => item.id !== next.id) };
    });
  }, [patchPanel]);

  const acceptThread = useCallback((incoming: WorkspaceThread) => {
    if (!cache.active()) return false;
    const id = incoming.conversation.id;
    const current = threadRef.current[id];
    const merged = mergeWorkspaceThreadChanges(incoming, current);
    if (!merged) { cache.invalidate(`thread:${id}`); return false; }
    const conversation = mergeConversationSnapshot(merged.conversation, current?.conversation);
    if (current && conversation === current.conversation) {
      setThreadError('');
      return true;
    }
    const known = new Map(current?.messages.map(message => [message.id, message]));
    const messages = merged.messages.map(message => {
      const existing = known.get(message.id);
      return existing && (existing === message || JSON.stringify(existing) === JSON.stringify(message)) ? existing : message;
    });
    cache.remember(`thread:${id}`);
    threadRef.current = { ...threadRef.current, [id]: { conversation, messages } };
    setThreads(threadRef.current);
    patchRow({ ...conversation, preview: conversation.preview?.slice(0, 120) });
    setThreadError('');
    return true;
  }, [cache, patchRow]);

  const loadThread = useCallback((id: string, force = false) => {
    const key = `thread:${id}`;
    if (force) cache.invalidate(key);
    return cache.read(key, panelFreshMs.chats, async signal => {
      const current = threadRef.current[id];
      const cursor = workspaceThreadCursor(current);
      const route = `/conversations/${id}`;
      const options = { workspaceId, workspaceKey, signal };
      const next = await workspaceApi<WorkspaceThread>(cursor ? `${route}?after=${cursor}` : route, options);
      return mergeWorkspaceThreadChanges(next, current) ?? workspaceApi<WorkspaceThread>(route, options);
    }, acceptThread).catch(failure => {
      if (!cache.active()) return;
      if (failure instanceof WorkspaceRequestError && failure.status === 404) {
        patchPanel('chats', inbox => ({ ...inbox, conversations: inbox.conversations.filter(item => item.id !== id) }));
        return;
      }
      setThreadError(threadRef.current[id] ? 'Couldn’t refresh the chat. Showing the last loaded messages.'
        : failure instanceof Error ? failure.message : 'Could not load the chat.');
    });
  }, [acceptThread, cache, patchPanel, workspaceId, workspaceKey]);

  useEffect(() => {
    setThreadError('');
    if (section === 'chats' && selected) void loadThread(selected);
  }, [loadThread, section, selected]);

  function patchLifetime(lifetime: WorkspaceLifetimeData) {
    cache.fence('header');
    setHeader(current => current && Date.parse(lifetime.expiresAt) >= Date.parse(current.lifetime.expiresAt)
      ? { ...current, lifetime: { ...current.lifetime, ...lifetime } } : current);
  }

  const refreshDashboard = () => {
    if (document.hidden || section !== 'dashboard') {
      cache.invalidate('dashboard');
      return;
    }
    if (dashboardTimer.current) return;
    dashboardTimer.current = setTimeout(() => {
      dashboardTimer.current = undefined;
      cache.invalidate('dashboard');
      if (currentSection.current === 'dashboard' && !document.hidden) void loadPanel('dashboard').catch(reportError);
    }, 1500);
  };

  function applyMetadata(next: WorkspaceConversationUpdate, modeChanged = true) {
    if (!cache.active()) return;
    const current = threadRef.current[next.id];
    if (current) {
      const conversation = mergeConversationSnapshot({ ...current.conversation, ...next }, current.conversation);
      threadRef.current = { ...threadRef.current, [next.id]: { ...current, conversation } };
      setThreads(threadRef.current);
    }
    const visibleRow = panels.chats?.conversations.find(item => item.id === next.id);
    if (visibleRow) patchRow({ ...visibleRow, ...next });
    else refreshRow(next.id);
    if (modeChanged && !document.hidden) void loadHeader(true);
    refreshDashboard();
  }

  function refreshRow(id: string) {
    if (section !== 'chats' || document.hidden) { cache.invalidate('chats'); return; }
    cache.invalidate(`row:${id}`);
    void cache.read(`row:${id}`, 0, signal =>
      workspaceApi<WorkspaceConversation | null>(`/staff-view?resource=row&chat=${id}`, { workspaceKey, workspaceId, signal }),
    next => next ? patchRow(next) : patchPanel('chats', inbox => ({
      ...inbox, conversations: inbox.conversations.filter(item => item.id !== id),
    }))).catch(reportError);
  }

  function applyChange(change: WorkspaceEvent) {
    if (!cache.active()) return;
    switch (change.kind) {
      case 'metadata': applyMetadata(change.conversation, change.modeChanged === true); break;
      case 'conversation': patchRow(change.conversation); refreshDashboard(); break;
      case 'thread':
        cache.invalidate(`thread:${change.id}`);
        if (section === 'chats' && !document.hidden && selected === change.id) void loadThread(change.id);
        else refreshRow(change.id);
        refreshDashboard();
        break;
      case 'roster': {
        const { student, removedStudentId, primaryStudent } = change;
        if (!student && !removedStudentId) {
          cache.invalidate('students');
          cache.invalidate('chats');
          if (section === 'students' || section === 'chats') void loadPanel(section).catch(reportError);
        } else if (student) {
          patchPanel('students', roster => ({
            ...roster, student: student.id === roster.student.id ? student : roster.student,
            students: roster.students.some(item => item.id === student.id)
              ? roster.students.map(item => item.id === student.id ? student : item) : [...roster.students, student],
          }));
          patchPanel('chats', inbox => ({ ...inbox, studentNames: { ...inbox.studentNames, [student.id]: student.name } }));
          patchPanel('dashboard', dashboard => ({ ...dashboard,
            recent: dashboard.recent.map(item => item.studentId === student.id ? { ...item, studentName: student.name } : item),
          }));
        } else if (removedStudentId) {
          const ownerId = workspaceKey ?? workspaceId;
          if (ownerId) clearStudentSnapshot(ownerId);
          for (const conversation of inboxRef.current?.conversations ?? []) {
            if (conversation.studentId === removedStudentId) cache.invalidate(`thread:${conversation.id}`);
          }
          patchPanel('students', roster => {
            const students = roster.students.filter(item => item.id !== removedStudentId);
            if (roster.student.id !== removedStudentId || !primaryStudent) return { ...roster, students };
            return { ...roster, student: primaryStudent, students: [primaryStudent, ...students.filter(item => item.id !== primaryStudent.id)] };
          });
          patchPanel('chats', inbox => {
            const studentNames = { ...inbox.studentNames };
            delete studentNames[removedStudentId];
            return { ...inbox, studentNames, conversations: inbox.conversations.filter(item => item.studentId !== removedStudentId) };
          });
          patchPanel('dashboard', dashboard => ({ ...dashboard,
            recent: dashboard.recent.filter(item => item.studentId !== removedStudentId),
          }));
          threadRef.current = Object.fromEntries(Object.entries(threadRef.current).filter(([, item]) => item.conversation.studentId !== removedStudentId));
          setThreads(threadRef.current);
          if (!document.hidden) void loadHeader(true);
        }
        refreshDashboard();
        break;
      }
      case 'lifetime': patchLifetime(change.lifetime); break;
      case 'ended': end(); break;
      case 'organization':
        cache.fence('header');
        setHeader(current => current ? { ...current, displayName: change.displayName } : current);
        break;
      case 'model': patchPanel('settings', () => ({ model: change.state })); break;
      case 'sources':
        invalidateStudentSnapshotPrompts(workspaceKey ?? workspaceId);
        if (change.source || change.removed) {
          patchPanel('sources', panel => ({
            ...panel,
            sources: change.source ? [change.source, ...panel.sources.filter(item => item.id !== change.source?.id)]
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              : panel.sources.filter(item => item.id !== change.sourceId),
          }));
        } else {
          cache.invalidate('sources');
          if (section === 'sources' && !document.hidden) void loadPanel('sources').catch(reportError);
        }
        refreshDashboard();
        break;
    }
  }

  async function reconcile(force: boolean) {
    if (force) cache.invalidateAll();
    await Promise.all([loadHeader(), loadPanel(section).catch(reportError)]);
    if (!cache.active()) return;
    if (section !== 'chats' || !selected) return;
    const latest = inboxRef.current?.conversations.find(item => item.id === selected);
    const current = threadRef.current[selected]?.conversation;
    if (latest && current && latest.revision === current.revision && latest.messageCount === current.messageCount
      && latest.updatedAt === current.updatedAt && cache.isFresh(`thread:${selected}`, panelFreshMs.chats)) return;
    void loadThread(selected, Boolean(latest && current && (latest.revision !== current.revision
      || latest.messageCount !== current.messageCount || latest.updatedAt !== current.updatedAt)));
  }
  const reconnect = useRef(reconcile);
  reconnect.current = reconcile;
  const stream = workspaceKey ? `/stream?workspaceKey=${encodeURIComponent(workspaceKey)}` : '/stream';
  useEventSource(initialized ? workspaceUrl(stream, workspaceId) : null, event => {
    let change: WorkspaceEvent;
    try { change = JSON.parse(event.data); } catch { void reconcile(true); return; }
    if (change?.kind && (!change.origin || change.origin !== workspaceRequestOrigin())) applyChange(change);
  }, () => { void reconcile(true); }, false, setConnection, true);

  useEffect(() => {
    if (!initialized) return;
    const visible = () => { if (!document.hidden) void reconnect.current(false); };
    document.addEventListener('visibilitychange', visible);
    const restore = (event: PageTransitionEvent) => { if (event.persisted && !document.hidden) void reconnect.current(true); };
    window.addEventListener('pageshow', restore);
    return () => {
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pageshow', restore);
    };
  }, [initialized]);

  useEffect(() => {
    if (!initialized || connection !== 'reconnecting') return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      void loadHeader(true);
      if (section === 'chats') {
        void loadPanel('chats', true).catch(reportError);
        if (selected) void loadThread(selected, true);
      }
    }, 15_000);
    return () => clearInterval(timer);
  }, [connection, initialized, loadHeader, loadPanel, loadThread, reportError, section, selected]);

  async function refresh(resource: 'workspace' | 'settings' | 'header' = 'workspace') {
    if (refreshing) return;
    setRefreshing(resource);
    try {
      if (resource === 'settings') await loadPanel('settings', true);
      else if (resource === 'header') await loadHeader(true);
      else await Promise.all([loadSection(true), initialized && loadHeader(true)]);
    } catch (failure) { reportError(failure); }
    finally { setRefreshing(undefined); }
  }

  const verifyLifetime = useCallback(() => { void loadHeader(true); }, [loadHeader]);

  return { header, panels, row, thread: selected ? threads[selected] : undefined, error, headerError, threadError, refreshing, connection,
    loadHeader, verifyLifetime, loadPanel, loadThread, applyChange, applyMetadata, acceptThread, patchLifetime, refreshDashboard, refresh, end };
}
