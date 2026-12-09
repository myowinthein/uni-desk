import type { SessionMessage } from '@/lib/types';

export function ChatMessageIdentity({ role, staffView = false, studentName }: {
  role: SessionMessage['role'];
  staffView?: boolean;
  studentName?: string;
}) {
  return (
    <div className="desk-message-role">
      {role === 'ai' && <span className="desk-mark" aria-hidden="true" />}
      {role === 'admin' && (
        <svg className="desk-staff-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
          <rect width="24" height="24" rx="5" fill="var(--success-text)" />
          <g fill="none" stroke="var(--success-bg)" strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="8.5" r="3" />
            <path d="M6.5 19v-1a5.5 5.5 0 0 1 11 0v1" />
          </g>
        </svg>
      )}
      <span>{role === 'ai' ? 'Uni Desk AI' : role === 'admin' ? 'Staff' : studentName ?? (staffView ? 'Student' : 'You')}</span>
    </div>
  );
}
