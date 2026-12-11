'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { ChatSidebar } from '@/app/chat/components/ChatSidebar';
import type { MessageJump, MessageScrollPositions } from '@/app/chat/components/use-message-scroll';
import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';
import { DeskShell } from '@/app/components/DeskShell';
import { PendingButton } from '@/app/components/PendingButton';
import type { StaffSection } from '@/lib/workspace/staff-contracts';
import type { WorkspaceLifetimeData, WorkspaceMessageMatch, WorkspaceSheet } from '@/lib/workspace/contracts';
import { workspaceApi } from '../client-api';
import { emptyChatState, type ChatState } from '../workspace-chat-state';
import { WorkspaceDashboard } from '../workspace-dashboard';
import { WorkspaceStudents } from '../workspace-students';
import { WorkspaceLifetime } from '../workspace-lifetime';
import { staffWorkspaceHref, staffWorkspaceLocation, studentWorkspaceHref } from '../workspace-navigation';
import { WorkspaceProfile } from '../workspace-profile';
import { WorkspaceSettings } from '../workspace-settings';
import { StaffSectionLoading, WorkspaceChatLoading } from '../workspace-view-loading';
import { WorkspaceFeedback, WorkspaceRetryFeedback } from '../workspace-feedback';
import { StaffSettingsPage } from './staff-settings-page';
import { StaffWorkspaceNavigation } from './staff-workspace-navigation';
import { useStaffWorkspace } from './use-staff-workspace';

const WorkspaceChat = lazy(() => import('../workspace-chat').then(module => ({ default: module.WorkspaceChat })));
const WorkspaceSources = lazy(() => import('../workspace-sources').then(module => ({ default: module.WorkspaceSources })));

export function WorkspaceStaff({ workspaceKey, workspaceId, verifiedLifetime }: {
  workspaceKey?: string; workspaceId?: string; verifiedLifetime?: WorkspaceLifetimeData;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const { chat: requested, chatParam, section, studentReturn } = useMemo(() => staffWorkspaceLocation(params), [params]);
  const rememberedChat = useRef(requested);
  const [assist, setAssist] = useState<{ expiresAt: number; token: string }>();
  const [supportAction, setSupportAction] = useState<'assist' | 'exit'>();
  const [assistError, setAssistError] = useState('');
  const supportLock = useRef(false);
  const readOnly = Boolean(workspaceId && !assist);
  const editsDisabled = readOnly || supportAction !== undefined;
  const scope = { workspaceKey, workspaceId, assistToken: assist?.token };
  const staff = useStaffWorkspace(scope, section, requested ?? rememberedChat.current, verifiedLifetime);
  const { header, panels, row, thread } = staff;
  const [chatStates, setChatStates] = useState<Record<string, ChatState>>({});
  const [messageJump, setMessageJump] = useState<MessageJump & { chatId: string }>();
  const drafts = useRef<Record<string, string>>({});
  const locks = useRef(new Set<string>());
  const positions = useRef<MessageScrollPositions>(new Map());
  const previews = useRef(new Map<string, WorkspaceSheet[]>());
  const [retryingThread, setRetryingThread] = useState(false);
  const inbox = panels.chats;
  const name = header?.displayName ?? undefined;
  const reconnecting = staff.connection === 'reconnecting';
  const selected = row?.id;
  const sessions = (inbox?.conversations ?? []).slice().sort((a, b) => {
    const byMode = Number(b.mode === 'requested') - Number(a.mode === 'requested');
    return byMode || (a.mode === 'requested'
      ? (a.requestedAt ?? a.updatedAt).localeCompare(b.requestedAt ?? b.updatedAt)
      : b.updatedAt.localeCompare(a.updatedAt)) || a.id.localeCompare(b.id);
  }).map(({ id, title, mode, preview, studentId, updatedAt }) => ({
    id, title, mode, preview, studentId, studentName: inbox?.studentNames[studentId], createdAt: updatedAt, lastActiveAt: updatedAt,
  }));

  function href(next: StaffSection, id = selected ?? requested ?? rememberedChat.current) {
    return staffWorkspaceHref(next, { workspace: workspaceId, chat: id, studentReturn });
  }

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    if (window.location.href !== event.currentTarget.href) window.history.pushState(null, '', event.currentTarget.href);
  }

  const searchMessages = useCallback((query: string, signal: AbortSignal) => {
    const params = new URLSearchParams({ resource: 'search', q: query });
    return workspaceApi<WorkspaceMessageMatch[]>(`/staff-view?${params}`, { workspaceKey, workspaceId, signal });
  }, [workspaceKey, workspaceId]);

  function switchConversation(id: string, messageId?: string) {
    setMessageJump(messageId ? { chatId: id, messageId, onReached: () => setMessageJump(undefined) } : undefined);
    if (messageId && (id !== selected || !thread?.messages.some(message => message.id === messageId))) {
      void staff.loadThread(id, true);
    }
    if (id !== selected) window.history.pushState(null, '', href('chats', id));
  }

  useEffect(() => {
    if (section !== 'chats' || !selected) return;
    rememberedChat.current = selected;
    if (chatParam !== selected) window.history.replaceState(null, '', staffWorkspaceHref('chats', {
      workspace: workspaceId, chat: selected, studentReturn,
    }));
  }, [chatParam, section, selected, studentReturn, workspaceId]);

  const studentHref = studentWorkspaceHref('chats', studentReturn ?? { student: row?.studentId, chat: row?.id });

  useEffect(() => {
    if (!assist) return;
    const timeout = setTimeout(() => setAssist(undefined), Math.max(0, assist.expiresAt - Date.now()));
    return () => clearTimeout(timeout);
  }, [assist]);

  async function changeSupportAccess(action: 'assist' | 'exit') {
    if (!workspaceId || supportLock.current) return;
    supportLock.current = true;
    setSupportAction(action);
    setAssistError('');
    const enable = action === 'assist' && !assist;
    try {
      const response = await fetch(`/api/admin/workspace-assist?workspace=${encodeURIComponent(workspaceId)}`, {
        method: enable ? 'POST' : 'DELETE',
      });
      if (response.status === 401) {
        router.replace('/admin/login');
        return;
      }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not change support access.');
      setAssist(enable ? result : undefined);
      if (action === 'exit') router.replace('/admin');
    } catch (failure) {
      setAssistError(failure instanceof Error ? failure.message : 'Could not change support access.');
    } finally {
      supportLock.current = false;
      setSupportAction(undefined);
    }
  }

  function exitFromBrand(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    void changeSupportAccess('exit');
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
  function loadFailure(message: string, resource: 'workspace' | 'settings' | 'header') {
    if (!message) return;
    return <WorkspaceRetryFeedback message={message} disabled={Boolean(staff.refreshing)}
      retrying={staff.refreshing === resource} onRetry={() => void staff.refresh(resource)} />;
  }
  const staleData = 'Couldn’t refresh. Showing the last loaded data.';
  const sectionError = loadFailure(staff.error && panels[section] || staff.headerError && header
    ? staleData : staff.error || staff.headerError, 'workspace');
  const geminiError = section === 'settings' ? loadFailure(staff.error && panels.settings ? staleData : staff.error, 'settings') : undefined;
  const organizationError = section === 'settings' ? loadFailure(staff.headerError && header ? staleData : staff.headerError, 'header') : undefined;
  const threadFeedback = staff.threadError ? <WorkspaceRetryFeedback message={staff.threadError}
    retrying={retryingThread} onRetry={retryThread} /> : undefined;

  return <DeskShell staff
    sidebar={section === 'chats' && <ChatSidebar key={workspaceId ?? workspaceKey} sessions={sessions} sessionId={selected ?? null} name={name}
      loading={!inbox} showLoadingStatus={false} staff studentNames={inbox?.studentNames}
      onSearchMessages={searchMessages} onSwitchSession={switchConversation} />}
    navigation={<>
      {workspaceId && <div className="desk-workspace-status">
        <p role="status">{readOnly ? 'You’re viewing as super admin with read-only access.'
          : 'You’re assisting as super admin with staff access.'}</p>
        <div className="desk-workspace-status-actions">
          <PendingButton className="staff-button" disabled={!header || supportAction === 'exit'} pending={supportAction === 'assist'}
            pendingLabel={readOnly ? 'Starting assistance…' : 'Stopping assistance…'} onClick={() => void changeSupportAccess('assist')}>
            {readOnly ? 'Assist as staff' : 'Stop assisting'}
          </PendingButton>
          <PendingButton className="staff-button" disabled={supportAction === 'assist'} pending={supportAction === 'exit'}
            pendingLabel="Returning…" onClick={() => void changeSupportAccess('exit')}>Back to Platform</PendingButton>
        </div>
        <span className={reconnecting ? 'button-progress' : 'sr-only'} role="status">
          {reconnecting && <><SpinnerIcon />Reconnecting…</>}
        </span>
      </div>}
      <StaffWorkspaceNavigation section={section} chat={selected ?? requested ?? rememberedChat.current}
        workspaceId={workspaceId} studentHref={studentHref} studentReturn={studentReturn}
        waiting={header?.waiting} loading={!header && !sectionError} onNavigate={navigate}
        onHomeClick={workspaceId ? exitFromBrand : undefined}
        sessionControl={(workspaceKey || workspaceId) && header && <WorkspaceLifetime lifetime={header.lifetime} workspaceKey={workspaceKey}
          workspaceId={workspaceId} assistToken={assist?.token} readOnly={editsDisabled}
          clientDeadline={deadline.current?.local} onUpdate={staff.patchLifetime} onExpire={staff.verifyLifetime}
          onEnded={() => {
            staff.end(false);
            if (workspaceId) void changeSupportAccess('exit');
          }} onUnconfirmed={() => void staff.loadHeader(true)} />} />
    </>}>
    {assistError && <div className="workspace-view-feedback"><WorkspaceFeedback message={assistError} /></div>}
    {section !== 'settings' && (panels[section]
      ? sectionError && <div className="workspace-view-feedback">{sectionError}</div>
      : <StaffSectionLoading section={section} error={sectionError} />)}
    {section === 'chats' && inbox && <Suspense fallback={<WorkspaceChatLoading title={row?.title}>Loading chat…</WorkspaceChatLoading>}>
      {!selected ? <p className="workspace-inbox-empty">Student messages and staff requests will appear here.</p>
        : thread ? <WorkspaceChat key={selected} thread={thread} staff starterQuestions={[]} workspaceId={workspaceId}
          requestWorkspaceKey={workspaceKey} assistToken={assist?.token} readOnly={editsDisabled} staffHref=""
          refreshFeedback={threadFeedback}
          studentName={inbox.studentNames[thread.conversation.studentId]}
          state={{ ...(chatStates[selected] ?? emptyChatState), draft: drafts.current[selected] ?? '' }}
          lock={locks.current} scrollPositions={positions.current} onDraft={(id, value) => { drafts.current[id] = value; }}
          messageJump={messageJump?.chatId === selected ? messageJump : undefined}
          update={change => setChatStates(current => ({
            ...current, [selected]: { ...(current[selected] ?? emptyChatState), ...change },
          }))} onThread={next => {
            if (!staff.acceptThread(next)) void staff.loadThread(next.conversation.id, true);
            if (next.conversation.mode !== row?.mode) void staff.loadHeader(true);
            staff.refreshDashboard();
          }} onMode={next => staff.applyMetadata(next, next.mode !== row?.mode)} />
        : <WorkspaceChatLoading title={row.title} error={threadFeedback}>Loading chat…</WorkspaceChatLoading>}
    </Suspense>}
    {section === 'dashboard' && panels.dashboard && <WorkspaceDashboard data={panels.dashboard}
      lifetime={header?.lifetime}
      chatHref={id => href('chats', id)} onChatClick={navigate} />}
    {section === 'students' && panels.students && <WorkspaceStudents students={panels.students.students}
      primaryStudentId={panels.students.student.id} primaryStudentRemovalEnabled={panels.students.primaryStudentRemovalEnabled}
      studentLimit={panels.students.studentLimit} scope={scope} readOnly={editsDisabled}
      onChange={staff.applyChange} onReload={async () => { await staff.loadPanel('students', true); }} />}
    {section === 'sources' && panels.sources && <Suspense fallback={<StaffSectionLoading section="sources" />}>
      <WorkspaceSources {...panels.sources} {...scope} readOnly={editsDisabled}
        previews={previews.current} onChange={staff.applyChange} onUpdate={() => staff.loadPanel('sources', true)} />
    </Suspense>}
    {section === 'settings' && <StaffSettingsPage geminiError={geminiError} organizationError={organizationError}
      gemini={panels.settings && <WorkspaceSettings key={panels.settings.model.preferred ?? ''} saved={panels.settings.model}
        scope={scope} readOnly={editsDisabled} loadError={geminiError} onSave={state => staff.applyChange({ kind: 'model', state })} />}
      organization={header && <WorkspaceProfile key={header.displayName} displayName={header.displayName} scope={scope}
        readOnly={editsDisabled} loadError={organizationError}
        onSave={displayName => staff.applyChange({ kind: 'organization', displayName })} />} />}
  </DeskShell>;
}
