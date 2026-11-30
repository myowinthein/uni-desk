'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { formatRelativeTime } from '@/lib/format';
import { navLinkStyle } from '@/lib/ui-styles';
import { useEventSource } from '@/lib/use-event-source';
import { ThemeToggle } from '@/app/chat/components/ThemeToggle';
import { ConversationSidebar } from '@/app/components/ConversationSidebar';
import type { SessionMode } from '@/lib/types';
import { groupSessionsByGuest, type AdminSession, type GuestGroup } from '@/lib/group-sessions';


const modeLabel: Record<SessionMode, string> = {
  ai: 'AI',
  requested: 'Requested',
  human: 'Live',
  ended: 'Ended',
};

const modeDot: Record<SessionMode, string> = {
  ai:        '#9ca3af',
  requested: '#f59e0b',
  human:     '#10b981',
  ended:     '#e5e7eb',
};

function GuestInfoDialog({ group, onClose }: { group: GuestGroup; onClose: () => void }) {
  const rows: [string, string][] = [
    ['Name',               group.name],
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
  const isChats = pathname === '/admin' || pathname.startsWith('/admin/sessions');
  const isSources = pathname === '/admin/sources';
  const isLeads = pathname === '/admin/leads';
  const isSettings = pathname === '/admin/settings';
  const activeSessionId = pathname.match(/^\/admin\/sessions\/([^/]+)/)?.[1] ?? null;

  const [sessions, setSessions] = useState<AdminSession[]>([]);
  const [readAt, setReadAt] = useState<Record<string, number>>({});
  const [viewGuest, setViewGuest] = useState<GuestGroup | null>(null);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const prevModesRef = useRef<Record<string, SessionMode>>({});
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
    try {
      const res = await fetch('/api/admin/sessions', { signal, cache: 'no-store' });
      if (signal.aborted) return;
      if (res.status === 401) {
        sessionsRefreshQueued.current = false;
        router.push('/admin/login');
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as AdminSession[];
      if (signal.aborted) return;

      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href;
        data.forEach((s) => {
          if (s.mode === 'requested' && prevModesRef.current[s.id] !== 'requested') {
            new Notification('Support requested', {
              body: `${s.name || `Guest #${s.guestId.slice(0, 8)}`} needs a human agent`,
              icon,
            });
          }
        });
      }
      prevModesRef.current = Object.fromEntries(data.map((s) => [s.id, s.mode]));
      setSessions(data);
    } catch (err) {
      if (!signal.aborted) console.error('Failed to fetch sessions', err);
    } finally {
      if (sessionsRequest.current === controller) {
        sessionsRequest.current = null;
        if (sessionsRefreshQueued.current) {
          sessionsRefreshQueued.current = false;
          void fetchLatestSessions();
        }
      }
    }
  }, [router]);

  useEffect(() => {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, []);

  useEffect(() => {
    if (activeSessionId) {
      setReadAt((prev) => ({ ...prev, [activeSessionId]: Date.now() }));
    }
  }, [activeSessionId]);

  useEffect(() => {
    if (isLogin) return;
    void fetchSessions();
    return () => {
      sessionsRefreshQueued.current = false;
      sessionsRequest.current?.abort();
      sessionsRequest.current = null;
    };
  }, [isLogin, fetchSessions]);

  useEventSource(isLogin ? null : '/api/admin/sessions/stream', fetchSessions, fetchSessions);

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

  const handleAccept = async (sessionId: string) => {
    setAcceptError(null);
    try {
      const res = await fetch(`/api/admin/sessions/${sessionId}/join`, { method: 'POST' });
      if (!res.ok) { setAcceptError('Failed to accept session. Please try again.'); return; }
      router.push(`/admin/sessions/${sessionId}`);
    } catch {
      setAcceptError('Network error. Failed to accept session.');
    }
  };

  const guestGroups = useMemo<GuestGroup[]>(() => groupSessionsByGuest(sessions), [sessions]);

  const latestSessionId = sessions.length > 0
    ? [...sessions].sort((a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime())[0].id
    : null;

  if (isLogin) return <>{children}</>;

  return (
    <div className="app-shell">
      {viewGuest && <GuestInfoDialog group={viewGuest} onClose={() => setViewGuest(null)} />}
      <ConversationSidebar title="Admin" admin>
        {(closeCompact) => (
          <>
            {acceptError && (
              <div
                style={{
                  margin: '8px 14px 0',
                  padding: '8px 10px',
                  fontSize: 12,
                  color: 'var(--danger)',
                  background: 'var(--danger-bg)',
                  borderRadius: 6,
                }}
              >
                {acceptError}
              </div>
            )}
            {guestGroups.length > 0 && (
              <div style={{ padding: '10px 14px 4px' }}>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: 'var(--text-4)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                  }}
                >
                  Guests ({guestGroups.length})
                </span>
              </div>
            )}
            <div style={{ flex: 1, overflowY: 'auto', padding: '4px 8px 8px' }}>
              {guestGroups.length === 0 ? (
                <div style={{ padding: '20px 8px', fontSize: 13, color: 'var(--text-4)', textAlign: 'center' }}>
                  No sessions yet.
                </div>
              ) : (
                guestGroups.map((group) => {
                  return (
                    <div
                      key={group.guestId}
                      style={{
                        marginBottom: 10,
                        border: '1px solid var(--border)',
                        borderRadius: 9,
                        background: 'var(--bg)',
                        overflow: 'hidden',
                      }}
                    >
                      {/* Guest header — click to view full info */}
                      <button
                        className="sidebar-session-action"
                        onClick={() => setViewGuest(group)}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 7,
                          width: '100%', padding: '9px 12px',
                          borderBottom: '1px solid var(--border)',
                          background: 'none', border: 'none', cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--text-4)" strokeWidth="2" style={{ flexShrink: 0 }}>
                          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
                        </svg>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          {group.name ? (
                            <div style={{ fontSize: 12, color: 'var(--text)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {group.name}
                            </div>
                          ) : (
                            <div style={{ fontFamily: 'monospace', fontSize: 11, color: 'var(--text-2)', fontWeight: 600 }}>
                              #{group.guestId === '__unknown__' ? 'unknown' : group.guestId.slice(0, 12)}
                            </div>
                          )}
                          {group.email ? (
                            <div style={{ fontSize: 11, color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 1 }}>
                              {group.email}
                            </div>
                          ) : (
                            <div style={{ fontSize: 11, color: 'var(--text-4)', fontStyle: 'italic' }}>No lead info</div>
                          )}
                        </div>
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="var(--text-4)" strokeWidth="2.5" style={{ flexShrink: 0 }}>
                          <path d="M9 18l6-6-6-6" />
                        </svg>
                      </button>

                      {/* Sessions under this guest */}
                      <div style={{ padding: '4px 6px' }}>
                        {group.sessions.map((s) => {
                          const isActive = s.id === activeSessionId;
                          const isRequested = s.mode === 'requested';
                          const hasUnread = !isActive &&
                            new Date(s.lastActiveAt).getTime() > (readAt[s.id] ?? 0);
                          return (
                            <div
                              key={s.id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 4,
                                marginBottom: 2,
                                borderRadius: 6,
                                background: isRequested ? 'var(--requested-bg)' : isActive ? 'var(--accent-bg)' : 'transparent',
                                border: isRequested ? '1px solid var(--requested-br)' : isActive ? '1px solid var(--accent-br)' : '1px solid transparent',
                              }}
                            >
                              <Link
                                href={`/admin/sessions/${s.id}`}
                                className="nav-link sidebar-session-action"
                                onClick={closeCompact}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  flex: 1,
                                  padding: '7px 8px',
                                  minWidth: 0,
                                }}
                              >
                                <span
                                  title={modeLabel[s.mode]}
                                  style={{
                                    width: 7, height: 7, borderRadius: '50%',
                                    background: modeDot[s.mode], flexShrink: 0,
                                  }}
                                />
                                <span
                                  style={{
                                    fontFamily: 'monospace', fontSize: 11,
                                    color: isActive ? 'var(--accent)' : 'var(--text-2)',
                                    flex: 1, overflow: 'hidden',
                                    textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                  }}
                                >
                                  #{s.id.slice(0, 8)}
                                </span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                                  {hasUnread && (
                                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent)', flexShrink: 0 }} />
                                  )}
                                  {s.lastActiveAt && <span style={{ fontSize: 9, color: 'var(--text-3)' }}>{formatRelativeTime(s.lastActiveAt)}</span>}
                                </div>
                              </Link>
                              {isRequested && (
                                <button
                                  onClick={() => handleAccept(s.id)}
                                  title="Accept request"
                                  style={{
                                    flexShrink: 0,
                                    marginRight: 6,
                                    padding: '3px 8px',
                                    fontSize: 11,
                                    fontWeight: 600,
                                    background: '#92400e',
                                    color: '#ffffff',
                                    border: 'none',
                                    borderRadius: 5,
                                    cursor: 'pointer',
                                    fontFamily: 'inherit',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  Accept
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}
      </ConversationSidebar>

      <div className="app-shell-content">
        <nav className="app-nav" aria-label="Admin navigation">
          <Link href={latestSessionId ? `/admin/sessions/${latestSessionId}` : '/admin'} className="nav-link" aria-current={isChats ? 'page' : undefined} style={navLinkStyle(isChats)}>💬 Chats</Link>
          <Link href="/admin/leads" className="nav-link" aria-current={isLeads ? 'page' : undefined} style={navLinkStyle(isLeads)}>🎯 Leads</Link>
          <Link href="/admin/sources" className="nav-link" aria-current={isSources ? 'page' : undefined} style={navLinkStyle(isSources)}>📂 Sources</Link>
          <Link href="/admin/settings" className="nav-link" aria-current={isSettings ? 'page' : undefined} style={navLinkStyle(isSettings)}>⚙ Settings</Link>
          <ThemeToggle />
          <div className="app-nav-divider" aria-hidden="true" />
          <button
            onClick={handleLogout}
            disabled={loggingOut}
            style={{
              padding: '6px 13px',
              fontSize: 13,
              background: 'transparent',
              border: '1px solid var(--field-border)',
              borderRadius: 6,
              color: 'var(--text-3)',
              fontFamily: 'inherit',
              whiteSpace: 'nowrap',
            }}
          >
            {loggingOut ? 'Signing out…' : 'Log out'}
          </button>
        </nav>
        {logoutError && <p className="admin-action-error" role="alert">{logoutError}</p>}

        {/* Main content */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
          {children}
        </div>
      </div>
    </div>
  );
}
