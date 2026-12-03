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

export function staffGuestReference(guestId: string) {
  return guestId && guestId !== '__unknown__' ? guestId.slice(0, 8).toUpperCase() : '';
}

function staffGuestDisplayName(name: string) {
  return name?.trim().replace(/\s+/g, ' ') ?? '';
}

export function repeatedStaffGuestNames(groups: readonly GuestGroup[]) {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { name, guestId } of groups) {
    const normalized = staffGuestDisplayName(name).toLowerCase();
    if (!normalized || !staffGuestReference(guestId)) continue;
    if (seen.has(normalized)) repeated.add(normalized);
    seen.add(normalized);
  }
  return repeated;
}

export function staffGuestLabel({ name, guestId }: Pick<GuestGroup, 'name' | 'guestId'>, repeatedNames?: ReadonlySet<string>) {
  const reference = staffGuestReference(guestId);
  const displayName = staffGuestDisplayName(name);
  if (!displayName) return reference ? `Guest ${reference}` : 'Unknown guest';
  return reference && repeatedNames?.has(displayName.toLowerCase())
    ? `${displayName} · Guest ${reference}`
    : displayName;
}

type InboxView = { query: string; filter: SessionMode | 'all'; page: number };

export const initialInboxView: InboxView = { query: '', filter: 'all', page: 1 };

export const AdminWorkspaceContext = createContext<{
  sessions: AdminSession[];
  repeatedGuestNames: ReadonlySet<string>;
  inboxState: 'loading' | 'ready' | 'error';
  inboxRefreshing: boolean;
  waiting: number | undefined;
  queueError: boolean;
  leadsVersion: number;
  threadReset: number;
  inboxView: InboxView;
  setInboxView: Dispatch<SetStateAction<InboxView>>;
  connection: 'connecting' | 'live' | 'reconnecting';
  refreshInbox: () => void;
  canEnableNotifications: boolean;
  enableNotifications: () => Promise<NotificationPermission>;
} | null>(null);
