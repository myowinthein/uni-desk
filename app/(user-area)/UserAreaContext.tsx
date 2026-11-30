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
import type { LeadData } from '@/lib/types';

const LS_GUEST_ID = 'chat:guestId';

export function getOrCreateGuestId(): string {
  try {
    const stored = localStorage.getItem(LS_GUEST_ID);
    if (stored) return stored;
    const id = crypto.randomUUID();
    localStorage.setItem(LS_GUEST_ID, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

interface ContextValue {
  guestId: string | null;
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
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [lead, setLeadRecord] = useState<LeadData | null>();
  const [pendingSession, setPendingSession] = useState<string | 'new' | null>(null);
  const hasLead = Boolean(lead);
  const leadRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    setGuestId(getOrCreateGuestId());
  }, []);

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
    if (!guestId || !hasLead) return;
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
  }, [guestId, hasLead]);

  return (
    <Ctx.Provider value={{
      guestId, sessions, setSessions, sessionsLoaded,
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
