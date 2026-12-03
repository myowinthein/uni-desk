'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { formatRelativeTime } from '@/lib/format';
import { useEventSource } from '@/lib/use-event-source';
import { DeskSectionMenu } from '@/app/components/DeskSectionMenu';
import { ThemeToggle } from '@/app/chat/components/ThemeToggle';
import { DeskShell } from '@/app/components/DeskShell';
import { PendingButton } from '@/app/components/PendingButton';
import { WorkspaceSwitcher } from './workspace-switcher';
import { ConversationSidebar } from '@/app/components/ConversationSidebar';
import { UUID_RE } from '@/lib/uuid';
import type { AdminInboxEvent, AdminQueue } from '@/lib/admin-inbox-events';
import { adminReadAborted, useAdminData } from './admin-data';
import type { SessionMode } from '@/lib/types';
import { groupSessionsByGuest, type AdminSession, type GuestGroup } from '@/lib/group-sessions';
import { AdminWorkspaceContext, initialInboxView, repeatedStaffGuestNames, staffGuestLabel, staffGuestReference, staffModeLabel } from './workspace';

function GuestInfoDialog({ group, onClose }: { group: GuestGroup; onClose: () => void }) {
  const rows: [string, string][] = [
    ['Name',               group.name],
    ['Guest ID',           staffGuestReference(group.guestId)],
    ['Email',              group.email],
    ['Phone',              group.phone],
    ['Country',            group.country],
    ['Education level',    group.educationLevel],
    ['Program of interest',group.programOfInterest],
    ['Intended intake',    group.intendedIntake],
  ];
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="guest-info-dialog"
      aria-labelledby="guest-info-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="guest-info-content">
        <div className="guest-info-header">
          <h2 id="guest-info-title">Guest info</h2>
          <button type="button" aria-label="Close guest info" onClick={() => dialog.current?.close()}>×</button>
        </div>
        <dl className="guest-info-details">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || '—'}</dd>
            </div>
          ))}
        </dl>
      </div>
    </dialog>
  );
}

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const admin = useAdminData();
  const showsGuestInbox = pathname !== '/admin/workspaces';
  const isChats = pathname === '/admin/chats' || pathname.startsWith('/admin/sessions');
  const isSources = pathname === '/admin/sources';
  const isLeads = pathname === '/admin/leads';
  const isSettings = pathname === '/admin/settings';
  const activeSessionId = pathname.match(/^\/admin\/sessions\/([^/]+)/)?.[1] ?? null;

  const [sessions, setSessions] = useState<AdminSession[]>([]);
  const sessionsRef = useRef(sessions);
  const [waiting, setWaiting] = useState<number>();
  const [queueError, setQueueError] = useState(false);
  const [leadsVersion, setLeadsVersion] = useState(0);
  const [threadReset, setThreadReset] = useState(0);
  const [inboxState, setInboxState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [inboxView, setInboxView] = useState(initialInboxView);
  const [inboxRefreshing, setInboxRefreshing] = useState(false);
  const [connection, setConnection] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | null>(null);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [readAt, setReadAt] = useState<Record<string, number>>({});
  const [viewGuest, setViewGuest] = useState<GuestGroup | null>(null);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const previousWaiting = useRef<Set<string>>();
  const queueTimer = useRef<ReturnType<typeof setTimeout>>();
  const inboxViewActive = useRef(isChats);
  inboxViewActive.current = isChats;

  const acceptQueue = useCallback((ids: string[]) => {
    const previous = previousWaiting.current;
    const added = previous ? ids.filter(id => !previous.has(id)).length : 0;
    if (added && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification('Uni Desk', {
          body: added === 1 ? 'A guest is waiting for staff.' : `${added} guests are waiting for staff.`,
        });
      } catch { /* Some browsers cannot display desktop notifications. */ }
    }
    previousWaiting.current = new Set(ids);
    setWaiting(ids.length);
    setQueueError(false);
  }, []);

  const fetchQueue = useCallback(async (force = false) => {
    try {
      const result = await admin.read<AdminQueue>('queue', force ? 0 : 30_000, async signal => {
        const response = await admin.request('/api/admin/sessions?view=queue', { signal });
        if (!response.ok) throw new Error();
        return response.json();
      });
      acceptQueue(result.ids);
    } catch (failure) { if (!adminReadAborted(failure)) setQueueError(true); }
  }, [acceptQueue, admin]);

  const fetchSessions = useCallback(async (force = true) => {
    if (!inboxViewActive.current) { await fetchQueue(force); return; }
    if (force) setInboxRefreshing(true);
    try {
      const result = await admin.read<AdminSession[]>('inbox', force ? 0 : 30_000, async signal => {
        const response = await admin.request('/api/admin/sessions?active=1', { signal });
        if (!response.ok) throw new Error();
        return response.json();
      });
      if (!inboxViewActive.current) return;
      const latest = admin.get<AdminSession[]>('inbox') ?? result;
      sessionsRef.current = latest;
      setSessions(latest);
      setInboxState('ready');
      acceptQueue(latest.filter(item => item.mode === 'requested').map(item => item.id));
    } catch (failure) {
      if (!adminReadAborted(failure)) setInboxState('error');
    } finally { setInboxRefreshing(false); }
  }, [acceptQueue, admin, fetchQueue]);

  function scheduleQueue() {
    if (queueTimer.current) return;
    queueTimer.current = setTimeout(() => {
      queueTimer.current = undefined;
      admin.invalidate('queue');
      void fetchQueue(true);
    }, 250);
  }

  function handleInboxChange(event: MessageEvent) {
    let change: AdminInboxEvent;
    try { change = JSON.parse(event.data); }
    catch {
      admin.invalidate('thread:', true);
      setThreadReset(version => version + 1);
      admin.invalidate('inbox');
      void fetchSessions();
      return;
    }
    if (change?.kind === 'leads') {
      admin.invalidate('leads:');
      setLeadsVersion(version => version + 1);
      if (isChats) void fetchSessions();
      else admin.invalidate('inbox');
      return;
    }
    if (change?.kind !== 'session' || !UUID_RE.test(change.id)) return;
    if (change.firstMessage) {
      admin.invalidate('leads:');
      if (isLeads) setLeadsVersion(version => version + 1);
    }
    if (change.id !== activeSessionId) admin.invalidate(`thread:${change.id}`);
    if (!isChats) {
      admin.invalidate('inbox');
      if (change.queueChanged) scheduleQueue();
      return;
    }
    // If a full inbox read is already running, replace it once so it sees the event.
    if (!admin.get<AdminSession[]>('inbox')) {
      admin.invalidate('inbox');
      void fetchSessions();
      return;
    }
    const key = `row:${change.id}`;
    admin.invalidate(key, true);
    void admin.read<AdminSession | null>(key, 0, async signal => {
      const response = await admin.request(`/api/admin/sessions?id=${change.id}`, { signal });
      if (!response.ok) throw new Error();
      return response.json();
    }).then(row => {
      if (!inboxViewActive.current) { admin.invalidate('inbox'); return; }
      const current = admin.get<AdminSession[]>('inbox') ?? sessionsRef.current;
      const existing = current.find(item => item.id === change.id);
      const items = current.filter(item => item.id !== change.id);
      if (row) items.push(row);
      items.sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt) || a.id.localeCompare(b.id));
      sessionsRef.current = items;
      setSessions(items);
      admin.set('inbox', items);
      setInboxState('ready');
      if (change.queueChanged || (existing?.mode === 'requested') !== (row?.mode === 'requested')) scheduleQueue();
    }).catch(failure => { if (!adminReadAborted(failure)) void fetchSessions(); });
  }

  useEffect(() => {
    if (showsGuestInbox && typeof Notification !== 'undefined') {
      setNotificationPermission(Notification.permission);
    }
  }, [showsGuestInbox]);

  const enableNotifications = async () => {
    try {
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);
      return permission;
    } catch {
      return 'denied' as const;
    }
  };

  useEffect(() => {
    if (activeSessionId) {
      setReadAt((prev) => ({ ...prev, [activeSessionId]: Date.now() }));
    }
  }, [activeSessionId]);

  useEffect(() => {
    if (!showsGuestInbox) { admin.invalidate('inbox'); admin.invalidate('queue'); return; }
    if (isChats) void fetchSessions(false);
    else { admin.invalidate('inbox'); void fetchQueue(); }
    const onVisible = () => { if (!document.hidden) void fetchSessions(false); };
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => { if (!document.hidden) void fetchSessions(true); }, isChats ? 60_000 : 30_000);
    return () => {
      clearInterval(timer);
      clearTimeout(queueTimer.current);
      queueTimer.current = undefined;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [admin, showsGuestInbox, isChats, fetchSessions, fetchQueue]);

  const inboxStream = isChats ? '/api/admin/sessions/stream' : '/api/admin/sessions/stream?view=queue';
  useEventSource(showsGuestInbox ? inboxStream : null, handleInboxChange,
    () => { admin.invalidate('thread:'); admin.invalidate('inbox'); void fetchSessions(); }, false, setConnection, true);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError(null);
    try {
      const response = await fetch('/api/admin/logout', { method: 'POST' });
      if (!response.ok && response.status !== 401) throw new Error('Logout failed');
      admin.leave();
    } catch {
      setLogoutError('Could not confirm that you signed out. Try again.');
    } finally {
      setLoggingOut(false);
    }
  };

  const handleAccept = async (sessionId: string, closeCompact: () => void) => {
    if (acceptingId) return;
    setAcceptingId(sessionId);
    setAcceptError(null);
    try {
      const res = await fetch(`/api/admin/sessions/${sessionId}/join`, { method: 'POST' });
      if (res.status === 401) { admin.leave(); return; }
      if (!res.ok) throw new Error('Could not accept request');
      closeCompact();
      router.push(`/admin/sessions/${sessionId}`);
    } catch {
      setAcceptError('Could not confirm the handoff. Open the conversation to check who is replying.');
    } finally {
      setAcceptingId(null);
      scheduleQueue();
    }
  };

  const guestGroups = useMemo<GuestGroup[]>(() => groupSessionsByGuest(sessions), [sessions]);
  const repeatedGuestNames = useMemo(() => repeatedStaffGuestNames(guestGroups), [guestGroups]);

  if (pathname === '/admin/workspaces') return <>{children}</>;

  return (
    <AdminWorkspaceContext.Provider value={{
      sessions, repeatedGuestNames, inboxState, inboxRefreshing, waiting, queueError, leadsVersion, threadReset, inboxView, setInboxView, connection, refreshInbox: fetchSessions,
      canEnableNotifications: notificationPermission === 'default', enableNotifications,
    }}>
      <DeskShell staff menu={
        <DeskSectionMenu title="Admin navigation" home="/admin" waiting={waiting} links={[
          { href: '/admin', label: 'Dashboard', current: pathname === '/admin' },
          { href: '/admin/chats', label: 'Chats', current: isChats },
          { href: '/admin/leads', label: 'Leads', current: isLeads },
          { href: '/admin/sources', label: 'Sources', current: isSources },
          { href: '/admin/settings', label: 'Settings', current: isSettings },
        ]} actions={<>
          <WorkspaceSwitcher fromDashboard={pathname === '/admin'} />
          <ThemeToggle />
          <PendingButton onClick={handleLogout} pending={loggingOut} pendingLabel="Signing out…" className="staff-button">
            Log out
          </PendingButton>
        </>} />
      } sidebar={activeSessionId ? <>

        {viewGuest && <GuestInfoDialog group={viewGuest} onClose={() => setViewGuest(null)} />}
        <ConversationSidebar title="Guest chats" admin>
          {(closeCompact) => (
            <>
              {acceptError && <p className="admin-action-error" role="alert">{acceptError}</p>}
              {!!guestGroups.length && (
                <p className="staff-sidebar-label">{guestGroups.length} {guestGroups.length === 1 ? 'guest' : 'guests'}</p>
              )}
              <div className="staff-sidebar-groups">
                {!guestGroups.length && (
                  <p className="staff-sidebar-empty">
                    {inboxState === 'loading' ? 'Loading conversations…' : inboxState === 'error' ? 'Could not load conversations.' : 'No conversations yet.'}
                  </p>
                )}
                {guestGroups.map((group) => {
                  const guestLabel = staffGuestLabel(group, repeatedGuestNames);
                  return (
                    <section className="staff-guest-group" key={group.guestId}>
                      <button
                        type="button"
                        className="sidebar-session-action staff-guest-details"
                        onClick={() => setViewGuest(group)}
                        aria-label={`Guest details for ${guestLabel}`}
                      >
                        <span className="staff-guest-name">
                          <strong>{guestLabel}</strong>
                          {group.email && <span>{group.email}</span>}
                        </span>
                        <span aria-hidden="true">›</span>
                      </button>

                      <ul className="staff-guest-sessions">
                        {group.sessions.map((session) => {
                          const isActive = session.id === activeSessionId;
                          const isRequested = session.mode === 'requested';
                          const hasUnread = !isActive &&
                            new Date(session.lastActiveAt).getTime() > (readAt[session.id] ?? 0);
                          return (
                            <li className="staff-sidebar-thread" data-active={isActive} key={session.id}>
                              <Link
                                href={`/admin/sessions/${session.id}`}
                                className="sidebar-session-action staff-sidebar-link"
                                aria-current={isActive ? 'page' : undefined}
                                onClick={closeCompact}
                              >
                                <span className="staff-sidebar-title">
                                  {hasUnread && <span className="staff-unread" role="img" aria-label="Unread" />}
                                  <span>{session.title || `Conversation #${session.id.slice(0, 8)}`}</span>
                                </span>
                                <span className="staff-sidebar-meta">
                                  <span className="staff-status" data-mode={session.mode}>{staffModeLabel[session.mode]}</span>
                                  {session.lastActiveAt && <span>{formatRelativeTime(session.lastActiveAt)}</span>}
                                </span>
                              </Link>
                              {isRequested && (
                                <PendingButton onClick={() => handleAccept(session.id, closeCompact)} disabled={acceptingId !== null}
                                  pending={acceptingId === session.id} pendingLabel="Joining…"
                                  aria-label={`Accept request for ${session.title || guestLabel}`} className="staff-button staff-accept">
                                  Accept
                                </PendingButton>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                })}
              </div>
            </>
          )}
        </ConversationSidebar>

      </> : undefined}>
        {logoutError && <p className="admin-action-error" role="alert">{logoutError}</p>}
        {children}
      </DeskShell>
    </AdminWorkspaceContext.Provider>
  );
}
