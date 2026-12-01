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

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isLogin = pathname === '/admin/login';
  const showsGuestInbox = !isLogin && pathname !== '/admin/workspaces';
  const isChats = pathname === '/admin/chats' || pathname.startsWith('/admin/sessions');
  const isSources = pathname === '/admin/sources';
  const isLeads = pathname === '/admin/leads';
  const isSettings = pathname === '/admin/settings';
  const activeSessionId = pathname.match(/^\/admin\/sessions\/([^/]+)/)?.[1] ?? null;

  const [sessions, setSessions] = useState<AdminSession[]>([]);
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
  const prevModesRef = useRef<Record<string, SessionMode> | null>(null);
  const sessionsRequest = useRef<AbortController | null>(null);
  const sessionsRefreshQueued = useRef(false);

  const fetchSessions = useCallback(async function fetchLatestSessions() {
    if (sessionsRequest.current) {
      sessionsRefreshQueued.current = true;
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    sessionsRequest.current = controller;
    setInboxRefreshing(true);
    try {
      const res = await fetch('/api/admin/sessions?active=1', { signal, cache: 'no-store' });
      if (signal.aborted) return;
      if (res.status === 401) {
        sessionsRefreshQueued.current = false;
        router.push('/admin/login');
        return;
      }
      if (!res.ok) throw new Error('Could not load conversations');
      const data = (await res.json()) as AdminSession[];
      if (signal.aborted) return;

      const previousModes = prevModesRef.current;
      if (previousModes && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const newRequests = data.filter((s) => s.mode === 'requested' && previousModes[s.id] !== 'requested');
        if (newRequests.length) {
          try {
            new Notification('Uni Desk', {
              body: newRequests.length === 1 ? 'A guest is waiting for staff.' : `${newRequests.length} guests are waiting for staff.`,
            });
          } catch {
            // The inbox remains available when the browser cannot display a notification.
          }
        }
      }
      prevModesRef.current = Object.fromEntries(data.map((s) => [s.id, s.mode]));
      setSessions(data);
      setInboxState('ready');
    } catch (err) {
      if (!signal.aborted) {
        setInboxState('error');
        console.error('Failed to fetch sessions', err);
      }
    } finally {
      if (sessionsRequest.current === controller) {
        sessionsRequest.current = null;
        if (sessionsRefreshQueued.current) {
          sessionsRefreshQueued.current = false;
          void fetchLatestSessions();
        } else {
          setInboxRefreshing(false);
        }
      }
    }
  }, [router]);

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
    if (!showsGuestInbox) {
      prevModesRef.current = null;
      setSessions([]);
      setReadAt({});
      setViewGuest(null);
      setAcceptError(null);
      setInboxRefreshing(false);
      setInboxView(initialInboxView);
      setConnection('connecting');
      return;
    }
    setInboxState('loading');
    void fetchSessions();
    return () => {
      sessionsRefreshQueued.current = false;
      sessionsRequest.current?.abort();
      sessionsRequest.current = null;
    };
  }, [showsGuestInbox, fetchSessions]);

  useEventSource(showsGuestInbox ? '/api/admin/sessions/stream' : null, fetchSessions, fetchSessions, true, setConnection);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError(null);
    try {
      const response = await fetch('/api/admin/logout', { method: 'POST' });
      if (!response.ok && response.status !== 401) throw new Error('Logout failed');
      router.replace('/admin/login');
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
      if (res.status === 401) { router.replace('/admin/login'); return; }
      if (!res.ok) throw new Error('Could not accept request');
      closeCompact();
      router.push(`/admin/sessions/${sessionId}`);
    } catch {
      setAcceptError('Could not confirm the handoff. Open the conversation to check who is replying.');
    } finally {
      setAcceptingId(null);
      void fetchSessions();
    }
  };

  const guestGroups = useMemo<GuestGroup[]>(() => groupSessionsByGuest(sessions), [sessions]);
  const repeatedGuestNames = useMemo(() => repeatedStaffGuestNames(guestGroups), [guestGroups]);

  if (pathname === '/admin/workspaces') return <>{children}</>;
  if (isLogin) return <div className="desk-theme staff-login-shell">{children}</div>;

  return (
    <AdminWorkspaceContext.Provider value={{
      sessions, repeatedGuestNames, inboxState, inboxRefreshing, inboxView, setInboxView, connection, refreshInbox: fetchSessions,
      canEnableNotifications: notificationPermission === 'default', enableNotifications,
    }}>
      <DeskShell staff menu={
        <DeskSectionMenu title="Admin navigation" home="/admin" waiting={sessions.filter(session => session.mode === 'requested').length} links={[
          { href: '/admin', label: 'Dashboard', current: pathname === '/admin' },
          { href: '/admin/chats', label: 'Chats', current: isChats },
          { href: '/admin/leads', label: 'Leads', current: isLeads },
          { href: '/admin/sources', label: 'Sources', current: isSources },
          { href: '/admin/settings', label: 'Settings', current: isSettings },
        ]} actions={<>
          <WorkspaceSwitcher />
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
