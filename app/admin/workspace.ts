'use client';

import { createContext } from 'react';
import type { AdminSession } from '@/lib/group-sessions';
import type { SessionMode } from '@/lib/types';

export const staffModeLabel: Record<SessionMode, string> = {
  ai: 'AI handling',
  requested: 'Staff requested',
  human: 'Staff handling',
  ended: 'Ended',
};

export const AdminWorkspaceContext = createContext<{
  sessions: AdminSession[];
  inboxState: 'loading' | 'ready' | 'error';
  refreshInbox: () => void;
} | null>(null);
