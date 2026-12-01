'use client';

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { usePathname } from 'next/navigation';
import type { SessionRow } from '@/app/chat/constants';
import type { GuestLifetime } from '@/lib/guest-lifetime';
import type { LeadData } from '@/lib/types';

async function startGuest() {
  const response = await fetch('/api/guest', { method: 'POST' });
  if (!response.ok) throw new Error('Could not start guest chat');
  return await response.json() as { guestId: string } & Partial<GuestLifetime>;
}

interface ContextValue {
  guestId: string | null;
  lifetime: GuestLifetime | null;
  setLifetime: (lifetime: GuestLifetime) => void;
  expired: boolean;
  setExpired: (expired: boolean) => void;
  guestError: boolean;
  guestConnecting: boolean;
  connectGuest: () => void;
  sessions: SessionRow[];
  setSessions: Dispatch<SetStateAction<SessionRow[]>>;
  sessionsLoaded: boolean;
  activeSessionId: string | null;
  setActiveSessionId: Dispatch<SetStateAction<string | null>>;
  lead: LeadData | null | undefined;
  setLead: (lead: LeadData) => void;
  // Signal for layout → chat page navigation. 'new' = new chat, string = session id.
  pendingSession: string | 'new' | null;
  setPendingSession: Dispatch<SetStateAction<string | 'new' | null>>;
}

const Ctx = createContext<ContextValue | null>(null);

export function UserAreaProvider({ children }: { children: React.ReactNode }) {
  const isProfile = usePathname() === '/profile';
  const [guestId, setGuestId] = useState<string | null>(null);
  const [lifetime, setLifetime] = useState<GuestLifetime | null>(null);
  const [expired, setExpired] = useState(false);
  const [guestError, setGuestError] = useState(false);
  const [guestConnecting, setGuestConnecting] = useState(false);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [lead, setLeadRecord] = useState<LeadData | null>();
  const [pendingSession, setPendingSession] = useState<string | 'new' | null>(null);
  const leadRequest = useRef<AbortController | null>(null);
  const connecting = useRef(false);
  const currentGuest = useRef<string>();

  const connectGuest = useCallback(async () => {
    if (connecting.current) return;
    connecting.current = true;
    setGuestConnecting(true);
    setGuestError(false);
    // First visits in multiple tabs should share the same newly issued cookie.
    try {
      const session = navigator.locks
        ? await navigator.locks.request('uni-desk-guest', startGuest)
        : await startGuest();
      if (session.guestId !== currentGuest.current) {
        currentGuest.current = session.guestId;
        setSessions([]);
        setSessionsLoaded(false);
        setLeadRecord(undefined);
        setActiveSessionId(null);
        setPendingSession(null);
      }
      setGuestId(session.guestId);
      setLifetime(session.expiresAt && session.maxExpiresAt ? { expiresAt: session.expiresAt, maxExpiresAt: session.maxExpiresAt } : null);
      setExpired(false);
    } catch {
      setGuestError(true);
    } finally {
      connecting.current = false;
      setGuestConnecting(false);
    }
  }, []);

  useEffect(() => {
    connectGuest();
  }, [connectGuest]);

  const setLead = useCallback((record: LeadData) => {
    leadRequest.current?.abort();
    leadRequest.current = null;
    setLeadRecord(record);
  }, []);

  const refreshLead = useCallback(async () => {
    if (!guestId || leadRequest.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    leadRequest.current = controller;

    try {
      const response = await fetch(`/api/guest/${guestId}/lead`, { signal, cache: 'no-store' });
      if (!response.ok && response.status !== 404) throw new Error('Could not load profile');
      const record = response.ok ? await response.json() as LeadData : null;
      if (!signal.aborted) setLeadRecord(record);
    } catch {
      if (!signal.aborted) setLeadRecord((current) => current === undefined ? null : current);
    } finally {
      if (leadRequest.current === controller) leadRequest.current = null;
    }
  }, [guestId]);

  useEffect(() => {
    void refreshLead();
    return () => {
      leadRequest.current?.abort();
      leadRequest.current = null;
    };
  }, [refreshLead]);

  useEffect(() => {
    if (!isProfile) return;
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refreshLead();
    };
    refreshWhenVisible();
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [isProfile, refreshLead]);

  useEffect(() => {
    if (!guestId) return;
    const ac = new AbortController();
    const { signal } = ac;

    fetch(`/api/guest/${guestId}/sessions`, { signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((list: SessionRow[]) => {
        if (signal.aborted) return;
        setSessions(Array.isArray(list) ? list : []);
        setSessionsLoaded(true);
      })
      .catch(() => { if (!signal.aborted) setSessionsLoaded(true); });

    return () => ac.abort();
  }, [guestId]);

  return (
    <Ctx.Provider value={{
      guestId, guestError, guestConnecting, connectGuest, lifetime, setLifetime, expired, setExpired, sessions, setSessions, sessionsLoaded,
      activeSessionId, setActiveSessionId,
      lead, setLead,
      pendingSession, setPendingSession,
    }}>
      {children}
    </Ctx.Provider>
  );
}

export function useUserArea() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useUserArea must be used within UserAreaProvider');
  return ctx;
}
