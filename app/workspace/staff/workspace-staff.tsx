'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { WorkspaceSwitcher } from '@/app/admin/workspace-switcher';
import { ChatSidebar } from '@/app/chat/components/ChatSidebar';
import type { MessageScrollPositions } from '@/app/chat/components/use-message-scroll';
import { DeskNavigation } from '@/app/components/DeskNavigation';
import { DeskShell } from '@/app/components/DeskShell';
import { PendingButton } from '@/app/components/PendingButton';
import { RouteLoading } from '@/app/components/RouteLoading';
import { UUID_RE } from '@/lib/uuid';
import { isStaffSection, staffSections, type StaffSection } from '@/lib/workspace/staff-contracts';
import type { WorkspaceSheet } from '@/lib/workspace/contracts';
import { WorkspaceChat, emptyChatState, type ChatState } from '../workspace-chat';
import { WorkspaceDashboard } from '../workspace-dashboard';
import { WorkspaceLeads } from '../workspace-leads';
import { WorkspaceLifetime } from '../workspace-lifetime';
import { WorkspacePage } from '../workspace-page';
import { WorkspaceProfile } from '../workspace-profile';
import { WorkspaceSettings } from '../workspace-settings';
import { WorkspaceSources } from '../workspace-sources';
import { useStaffWorkspace } from './use-staff-workspace';

export function WorkspaceStaff({ workspaceKey, workspaceId }: { workspaceKey?: string; workspaceId?: string }) {
  const params = useSearchParams();
  const chatParam = params.get('chat');
  const requested = chatParam && UUID_RE.test(chatParam) ? chatParam.toLowerCase() : null;
  const view = params.get('view');
  const section = isStaffSection(view) ? view : requested ? 'chats' : 'dashboard';
  const [assist, setAssist] = useState<{ expiresAt: number; token: string }>();
  const [assisting, setAssisting] = useState(false);
  const [assistError, setAssistError] = useState('');
  const readOnly = Boolean(workspaceId && !assist);
  const scope = { workspaceKey, workspaceId, assistToken: assist?.token };
  const staff = useStaffWorkspace(scope, section, requested);
  const { header, panels, row, thread } = staff;
  const [chatStates, setChatStates] = useState<Record<string, ChatState>>({});
  const drafts = useRef<Record<string, string>>({});
  const locks = useRef(new Set<string>());
  const positions = useRef<MessageScrollPositions>(new Map());
  const previews = useRef(new Map<string, WorkspaceSheet[]>());
  const [retryingThread, setRetryingThread] = useState(false);
  const inbox = panels.chats;
  const name = header?.displayName ?? undefined;
  const selected = row?.id;
  const sessions = (inbox?.conversations ?? []).slice().sort((a, b) => {
    const byMode = Number(b.mode === 'requested') - Number(a.mode === 'requested');
    return byMode || (a.mode === 'requested'
      ? (a.requestedAt ?? a.updatedAt).localeCompare(b.requestedAt ?? b.updatedAt)
      : b.updatedAt.localeCompare(a.updatedAt)) || a.id.localeCompare(b.id);
  }).map(({ id, title, mode, preview, studentId, updatedAt }) => ({
    id, title, mode, preview, studentName: inbox?.studentNames[studentId], createdAt: updatedAt, lastActiveAt: updatedAt,
  }));

  function href(next: StaffSection, id = selected ?? requested) {
    const search = new URLSearchParams({ view: next });
    if (workspaceId) search.set('workspace', workspaceId);
    if (id) search.set('chat', id);
    return `${workspaceId ? '/admin/workspaces' : '/workspace/staff'}?${search}`;
  }

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    if (window.location.href !== event.currentTarget.href) window.history.pushState(null, '', event.currentTarget.href);
  }

  function switchConversation(id: string) {
    if (id !== selected) window.history.pushState(null, '', href('chats', id));
  }

  useEffect(() => {
    if (section !== 'chats' || !selected || chatParam === selected) return;
    const url = new URL(window.location.href);
    url.searchParams.set('chat', selected);
    window.history.replaceState(null, '', url.pathname + url.search);
  }, [chatParam, section, selected]);

  const studentSearch = new URLSearchParams({ view: 'chats' });
  if (row) {
    studentSearch.set('student', row.studentId);
    studentSearch.set('chat', row.id);
  }
  const studentHref = `/workspace?${studentSearch}`;

  useEffect(() => {
    if (!assist) return;
    const timeout = setTimeout(() => setAssist(undefined), Math.max(0, assist.expiresAt - Date.now()));
    return () => clearTimeout(timeout);
  }, [assist]);

  async function toggleAssist() {
    if (!workspaceId || assisting) return;
    setAssisting(true);
    setAssistError('');
    try {
      const response = await fetch(`/api/admin/workspace-assist?workspace=${encodeURIComponent(workspaceId)}`, {
        method: assist ? 'DELETE' : 'POST',
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setAssist(result.token ? result : undefined);
    } catch (failure) {
      setAssistError(failure instanceof Error ? failure.message : 'Could not change support access.');
    } finally { setAssisting(false); }
  }

  async function retryThread() {
    if (!selected) return;
    setRetryingThread(true);
    try { await staff.loadThread(selected, true); }
    finally { setRetryingThread(false); }
  }

  const deadline = useRef<{ expiresAt: string; serverNow?: string; local: number }>();
  if (header && (deadline.current?.expiresAt !== header.lifetime.expiresAt || deadline.current.serverNow !== header.lifetime.serverNow)) {
    const { expiresAt, serverNow } = header.lifetime;
    deadline.current = { expiresAt, serverNow, local: serverNow
      ? Date.now() + Math.max(0, Date.parse(expiresAt) - Date.parse(serverNow)) : Date.parse(expiresAt) };
  }
  useEffect(() => {
    if (!workspaceId || !header) return;
    const timer = setTimeout(() => void staff.loadHeader(true),
      Math.max(100, (deadline.current?.local ?? Date.now()) - Date.now() + 100));
    return () => clearTimeout(timer);
  }, [workspaceId, header, staff.loadHeader]);

  return <DeskShell staff
    sidebar={section === 'chats' && <ChatSidebar sessions={sessions} sessionId={selected ?? null} name={name}
      loading={!inbox && !staff.error} staff onSwitchSession={switchConversation} />}
    navigation={<DeskNavigation home={workspaceId ? '/admin' : '/'} label="Staff workspace navigation"
      workspaceSections={{ collapseOnMobile: true, waiting: header?.waiting }}
      links={staffSections.map(([id, label]) => ({ href: href(id), label, current: section === id, onClick: navigate }))}
      viewSwitch={workspaceId ? undefined : { href: studentHref, label: 'Student view', accessibleLabel: 'Switch to student view' }}
      sessionControl={workspaceKey && header && <WorkspaceLifetime lifetime={header.lifetime} workspaceKey={workspaceKey}
        clientDeadline={deadline.current?.local} onUpdate={staff.patchLifetime} onExpire={staff.verifyLifetime}
        onEnded={() => staff.end(false)} onUnconfirmed={() => void staff.loadHeader(true)} />}
      actions={workspaceId ? <WorkspaceSwitcher selected={workspaceId} /> : undefined} />}>
    {workspaceId && <div className="desk-workspace-status">
      <p><strong>{name ?? 'Education Workspace'}</strong> · {readOnly ? 'Viewing as super admin' : 'Assisting as staff'}</p>
      <PendingButton className="staff-button" disabled={!header} pending={assisting}
        pendingLabel={readOnly ? 'Starting assistance…' : 'Stopping assistance…'} onClick={toggleAssist}>
        {readOnly ? 'Assist as staff' : 'Stop assisting'}
      </PendingButton>
      <span className="workspace-muted" role="status">{staff.connection === 'live' ? 'Live updates' : staff.connection === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}</span>
    </div>}
    {assistError && <p className="workspace-error" role="alert">{assistError}</p>}
    {staff.error && <p className="workspace-error" role="alert">{staff.error}{' '}
      <PendingButton className="workspace-button" pending={staff.refreshing} pendingLabel="Retrying…" onClick={staff.refresh}>Retry</PendingButton>
    </p>}
    {!staff.error && !panels[section] && <RouteLoading>{header ? 'Loading this section…' : 'Opening Staff View…'}</RouteLoading>}
    {section === 'chats' && inbox && <>
      {staff.threadError && <div className="workspace-error"><p role="alert">{staff.threadError}</p>
        <PendingButton className="workspace-button" pending={retryingThread} pendingLabel="Retrying…" onClick={retryThread}>Retry</PendingButton>
      </div>}
      {!selected ? <p className="workspace-inbox-empty">Student messages and staff requests will appear here.</p>
        : thread ? <WorkspaceChat key={selected} thread={thread} staff starterQuestions={[]} workspaceId={workspaceId}
          requestWorkspaceKey={workspaceKey} assistToken={assist?.token} readOnly={readOnly} staffHref=""
          studentName={inbox.studentNames[thread.conversation.studentId]}
          state={{ ...(chatStates[selected] ?? emptyChatState), draft: drafts.current[selected] ?? '' }}
          lock={locks.current} scrollPositions={positions.current} onDraft={(id, value) => { drafts.current[id] = value; }}
          update={change => setChatStates(current => ({
            ...current, [selected]: { ...(current[selected] ?? emptyChatState), ...change },
          }))} onThread={next => {
            if (!staff.acceptThread(next)) void staff.loadThread(next.conversation.id, true);
            if (next.conversation.mode !== row?.mode) void staff.loadHeader(true);
            staff.refreshDashboard();
          }} onMode={next => staff.applyMetadata(next, next.mode !== row?.mode)} />
        : !staff.threadError && <RouteLoading>Loading conversation…</RouteLoading>}
    </>}
    {section === 'dashboard' && panels.dashboard && <WorkspaceDashboard name={name} data={panels.dashboard}
      waitingCount={header?.waiting ?? 0} refreshing={staff.refreshing} onRefresh={staff.refresh}
      chatHref={id => href('chats', id)} onChatClick={navigate} />}
    {section === 'students' && panels.students && <WorkspaceLeads students={panels.students.students}
      studentLimit={panels.students.studentLimit} scope={scope} readOnly={readOnly}
      onChange={staff.applyChange} onReload={async () => { await staff.loadPanel('students', true); }} />}
    {section === 'sources' && panels.sources && <WorkspaceSources {...panels.sources} {...scope} readOnly={readOnly}
      previews={previews.current} onChange={staff.applyChange} onUpdate={() => staff.loadPanel('sources', true)} />}
    {section === 'settings' && panels.settings && <WorkspacePage title="Settings">
      <div className="desk-settings-grid">
        <WorkspaceSettings key={panels.settings.model.preferred ?? ''} saved={panels.settings.model} scope={scope}
          readOnly={readOnly} onSave={state => staff.applyChange({ kind: 'model', state })} />
        {workspaceKey && header && <WorkspaceProfile key={header.displayName} displayName={header.displayName} workspaceKey={workspaceKey}
          onSave={displayName => staff.applyChange({ kind: 'organization', displayName })} />}
      </div>
    </WorkspacePage>}
  </DeskShell>;
}
