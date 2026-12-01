'use client';

import { createContext, type Dispatch, type SetStateAction } from 'react';
import type { AdminSession, GuestGroup } from '@/lib/group-sessions';
import type { SessionMode } from '@/lib/types';

export const staffModeLabel: Record<SessionMode, string> = {
  ai: 'AI handling',
  requested: 'Waiting for staff',
  human: 'Staff handling',
  ended: 'Ended',
};

export function staffGuestLabel({ name, guestId }: Pick<GuestGroup, 'name' | 'guestId'>) {
  if (!guestId || guestId === '__unknown__') return name || 'Unknown guest';
  const reference = `Guest ${guestId.slice(0, 8).toUpperCase()}`;
  return name ? `${name} · ${reference}` : reference;
}

type InboxView = { query: string; filter: SessionMode | 'all'; page: number };

export const initialInboxView: InboxView = { query: '', filter: 'all', page: 1 };

export const AdminWorkspaceContext = createContext<{
  sessions: AdminSession[];
  inboxState: 'loading' | 'ready' | 'error';
  inboxRefreshing: boolean;
  inboxView: InboxView;
  setInboxView: Dispatch<SetStateAction<InboxView>>;
  connection: 'connecting' | 'live' | 'reconnecting';
  refreshInbox: () => void;
  canEnableNotifications: boolean;
  enableNotifications: () => Promise<NotificationPermission>;
} | null>(null);
