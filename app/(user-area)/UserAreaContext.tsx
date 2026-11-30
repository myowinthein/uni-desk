'use client';

import {
  createContext,
  useContext,
  useState,
  useEffect,
  type Dispatch,
  type SetStateAction,
} from 'react';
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
  const [guestId, setGuestId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [lead, setLead] = useState<LeadData | null>();
  const [pendingSession, setPendingSession] = useState<string | 'new' | null>(null);
  const hasLead = Boolean(lead);

  useEffect(() => {
    const gid = getOrCreateGuestId();
    setGuestId(gid);
    const ac = new AbortController();
    const { signal } = ac;

    fetch(`/api/guest/${gid}/lead`, { signal })
      .then((r) => (r.ok ? r.json() as Promise<LeadData> : null))
      .then((record) => {
        if (!signal.aborted) setLead(record);
      })
      .catch(() => { if (!signal.aborted) setLead(null); });

    return () => ac.abort();
  }, []);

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
