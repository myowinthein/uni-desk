export type AdminInboxEvent =
  | { kind: 'session'; id: string; queueChanged?: boolean; firstMessage?: boolean }
  | { kind: 'leads' };

export type AdminQueue = { waiting: number; ids: string[] };

export function isAdminQueueEvent(message: string) {
  try {
    const change: AdminInboxEvent = JSON.parse(message);
    return change.kind === 'leads' || (change.kind === 'session' && (change.queueChanged === true || change.firstMessage === true));
  } catch {
    // Older publishers still send a full-inbox invalidation.
    return true;
  }
}
