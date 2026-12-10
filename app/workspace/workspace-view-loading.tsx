import type { ReactNode } from 'react';
import { ChatTitle } from '@/app/chat/components/ChatTitle';
import { RouteLoading } from '@/app/components/RouteLoading';
import type { StaffSection } from '@/lib/workspace/staff-contracts';
import { StaffSettingsPage } from './staff/staff-settings-page';
import { WorkspacePage } from './workspace-page';

const staffPages = {
  dashboard: ['Workspace dashboard', 'Loading dashboard…'],
  students: ['Students', 'Loading student records…'],
  sources: ['Sources', 'Loading sources…'],
} as const;

export function WorkspaceChatLoading({ title = 'Chats', children = 'Loading chats…', error }: {
  title?: string; children?: string; error?: ReactNode;
}) {
  return <section className="workspace-thread" aria-labelledby="workspace-thread-title">
    <header className="desk-chat-header">
      <div className="desk-chat-heading"><ChatTitle id="workspace-thread-title" heading="h2" title={title} /></div>
    </header>
    {error ? <div className="workspace-load-feedback">{error}</div> : <RouteLoading>{children}</RouteLoading>}
  </section>;
}

export function StaffSectionLoading({ section, error }: { section: StaffSection; error?: ReactNode }) {
  if (section === 'chats') return <WorkspaceChatLoading error={error} />;
  if (section === 'settings') return <StaffSettingsPage />;
  const [title, message] = staffPages[section];
  return <WorkspacePage title={title}>
    <section className="workspace-page-section workspace-card">
      {error ? <div className="workspace-load-feedback">{error}</div> : <RouteLoading>{message}</RouteLoading>}
    </section>
  </WorkspacePage>;
}

export function StudentSectionLoading({ profile, error, checking = false }: {
  profile: boolean; error?: ReactNode; checking?: boolean;
}) {
  const message = checking ? 'Checking your workspace…' : profile ? 'Loading profile…' : 'Loading chats…';
  if (!profile) return <WorkspaceChatLoading title="Chat" error={error}>{message}</WorkspaceChatLoading>;
  return <WorkspacePage title="Student profile" narrow>
    <section className="workspace-page-section workspace-card">
      <h2>Profile details</h2>
      {error ? <div className="workspace-load-feedback">{error}</div> : <RouteLoading>{message}</RouteLoading>}
    </section>
  </WorkspacePage>;
}
