import type { SessionMessage } from '@/lib/types';

export function ChatMessageIdentity({ role, staffView = false }: {
  role: SessionMessage['role'];
  staffView?: boolean;
}) {
  return (
    <div className="desk-message-role">
      {role === 'ai' && <span className="desk-mark" aria-hidden="true" />}
      {role === 'admin' && (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M5 21v-2a7 7 0 0 1 14 0v2" />
        </svg>
      )}
      {role === 'ai' ? 'Uni Desk AI' : role === 'admin' ? 'Staff' : staffView ? 'Student' : 'You'}
    </div>
  );
}
