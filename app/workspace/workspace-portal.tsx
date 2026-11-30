'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { AnswerSources } from '@/app/chat/components/AnswerSources';
import { MessageLengthHint } from '@/app/components/MessageLengthHint';
import { ReferenceMarkdown } from '@/app/components/ReferenceMarkdown';
import { RouteLoading } from '@/app/components/RouteLoading';
import { TabList, TabPanel } from '@/app/components/Tabs';
import { ThemeToggle } from '@/app/chat/components/ThemeToggle';
import { useMessageScroll } from '@/app/chat/components/use-message-scroll';
import { demoStarterQuestions } from '@/lib/demo-admissions';
import { formatRelativeTime } from '@/lib/format';
import { messageTooLong } from '@/lib/message-limits';
import type { SessionMode } from '@/lib/types';
import { useEventSource } from '@/lib/use-event-source';
import { UUID_RE } from '@/lib/uuid';
import type { WorkspaceData, WorkspaceThread } from '@/lib/workspace/contracts';
import { WorkspaceRequestError, workspaceApi } from './client-api';
import { WorkspaceLeads } from './workspace-leads';
import { WorkspaceProfile } from './workspace-profile';
import { WorkspaceSources } from './workspace-sources';

const statusLabel: Record<SessionMode, string> = {
  ai: 'AI handling', requested: 'Waiting for staff', human: 'Staff handling', ended: 'Ended',
};
const roleLabels = { guest: 'Student', ai: 'Uni Desk AI', admin: 'Staff' };
const staffTabs = ['Inbox', 'Sources', 'Leads', 'Settings'];

function WorkspaceChat({ thread, staff, reload }: { thread: WorkspaceThread; staff: boolean; reload: () => Promise<void> }) {
  const { conversation, messages } = thread;
  const { id, mode } = conversation;
  const [draft, setDraft] = useState('');
  const [composing, setComposing] = useState(false);
  const [busy, setBusy] = useState<'message' | 'mode' | null>(null);
  const [error, setError] = useState('');
  const pending = useRef<{ requestId: string; text: string } | null>(null);
  const lock = useRef(false);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
  const { historyRef, onHistoryScroll, followLatest } = useMessageScroll(id, messages, busy);
  const canReply = staff ? mode === 'human' : mode !== 'ended';

  async function changeMode(action: 'request' | 'join' | 'leave' | 'end') {
    if (lock.current) return;
    lock.current = true;
    setBusy('mode');
    setError('');
    try {
      await workspaceApi(`/conversations/${id}`, { method: 'POST', body: { action } });
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not confirm the change. Check who is replying.');
    } finally {
      await reload();
      lock.current = false;
      setBusy(null);
    }
  }

  async function send() {
    const text = draft.trim();
    if (!text || lock.current || !canReply || messageTooLong(text)) return;
    lock.current = true;
    setBusy('message');
    setError('');
    followLatest();
    const requestId = pending.current?.text === text ? pending.current.requestId : crypto.randomUUID();
    pending.current = { requestId, text };
    const clearDraft = () => { pending.current = null; setDraft(''); };
    try {
      await workspaceApi(`/conversations/${id}`, {
        method: 'POST', body: { action: 'message', role: staff ? 'admin' : 'guest', requestId, text },
      });
      clearDraft();
    } catch (error) {
      if (error instanceof WorkspaceRequestError && error.messageSaved) {
        clearDraft();
        setError(error.message);
      } else {
        const latest = await workspaceApi<WorkspaceThread>(`/conversations/${id}`).catch(() => null);
        if (latest?.messages.some((message) => message.clientMessageId === requestId)) clearDraft();
        else setError(error instanceof WorkspaceRequestError ? error.message : 'Could not confirm the reply. Your draft is still here.');
      }
    } finally {
      await reload();
      lock.current = false;
      setBusy(null);
    }
  }

  return (
    <section className="workspace-card workspace-thread" aria-labelledby="workspace-thread-title">
      <header className="workspace-heading-row">
        <div>
          <h2 id="workspace-thread-title">{conversation.title}</h2>
          <span className="workspace-mode" data-mode={mode} role="status">{statusLabel[mode]}</span>
        </div>
        <div className="workspace-actions" aria-label="Conversation actions">
          {staff && mode !== 'ended' && (
            <button type="button" className="workspace-button" disabled={busy !== null} onClick={() => changeMode(mode === 'human' ? 'leave' : 'join')}>
              {mode === 'human' ? 'Hand back to AI' : mode === 'requested' ? 'Accept & join' : 'Take over chat'}
            </button>
          )}
          {!staff && mode === 'ai' && (
            <button type="button" className="workspace-button" disabled={busy !== null} onClick={() => changeMode('request')}>Request staff</button>
          )}
          {!staff && mode !== 'ended' && (
            <button type="button" className="workspace-button" disabled={busy !== null} onClick={() => changeMode('end')}>End chat</button>
          )}
        </div>
      </header>
      {!staff && mode === 'requested' && <p className="workspace-callout">Open Staff View and accept the request to try a handoff.</p>}
      <div ref={historyRef} onScroll={onHistoryScroll} className="workspace-history" role="region" aria-label="Messages" tabIndex={0}>
        {!messages.length && (
          <div className="workspace-thread-empty">
            <p>{staff ? 'Student messages will appear here.' : 'Ask a question about a program or its requirements.'}</p>
            {!staff && canReply && demoStarterQuestions.slice(0, 2).map((question) => (
              <button type="button" key={question} className="workspace-button" onClick={() => { setDraft(question); draftRef.current?.focus(); }}>
                {question}
              </button>
            ))}
          </div>
        )}
        {messages.map((message) => (
          <article key={message.id} className="workspace-message" data-role={message.role}>
            <p className="workspace-message-role">{roleLabels[message.role]}</p>
            {message.role === 'ai'
              ? <div className="md-body"><ReferenceMarkdown>{message.text}</ReferenceMarkdown></div>
              : <p className="workspace-message-body">{message.text}</p>}
            <AnswerSources sources={message.sources} />
          </article>
        ))}
      </div>
      {error && <p className="workspace-error" role="alert">{error}</p>}
      {canReply && (
        <form onSubmit={(event) => { event.preventDefault(); void send(); }} className="workspace-composer">
          <div className="workspace-input-row">
            <textarea ref={draftRef} aria-label={staff ? 'Staff reply' : 'Question'} aria-describedby={hintId}
              rows={2} placeholder={staff ? 'Reply as staff…' : 'Ask about your sources…'} disabled={busy !== null}
              value={draft} onChange={(event) => setDraft(event.target.value)}
              onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send();
                }
              }} />
            <button type="submit" className="desk-primary" disabled={busy !== null || !draft.trim() || messageTooLong(draft)}>
              {busy === 'message' ? 'Sending…' : 'Send'}
            </button>
          </div>
          <MessageLengthHint id={hintId} value={draft} composing={composing} />
        </form>
      )}
    </section>
  );
}

export function WorkspacePortal() {
  const staff = usePathname() === '/workspace/staff';
  const chatParam = useSearchParams().get('chat');
  const router = useRouter();
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [defaultChat, setDefaultChat] = useState<string | null>(null);
  const selected = chatParam && UUID_RE.test(chatParam) ? chatParam : defaultChat;
  const [thread, setThread] = useState<WorkspaceThread | null>(null);
  const [tab, setTab] = useState(0);
  const [error, setError] = useState('');
  const [threadError, setThreadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [connection, setConnection] = useState<'live' | 'reconnecting' | 'connecting'>('connecting');
  const dataRequest = useRef<AbortController | null>(null);
  const threadRequest = useRef<AbortController | null>(null);
  const tabsId = useId();

  const loadData = useCallback(async () => {
    dataRequest.current?.abort();
    const controller = new AbortController();
    dataRequest.current = controller;
    try {
      const latest = await workspaceApi<WorkspaceData>('', { signal: controller.signal });
      if (controller.signal.aborted) return;
      setData(latest);
      setError('');
      setDefaultChat((id) => id ?? latest.conversations[0]?.id ?? null);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof WorkspaceRequestError && error.status === 401) router.replace('/workspace/sign-in');
      else setError('Could not refresh your workspace.');
    }
  }, [router]);

  const loadThread = useCallback(async () => {
    if (!selected) return;
    threadRequest.current?.abort();
    const controller = new AbortController();
    threadRequest.current = controller;
    try {
      const latest = await workspaceApi<WorkspaceThread>(`/conversations/${selected}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setThread(latest);
      setThreadError('');
    } catch (error) {
      if (!controller.signal.aborted) setThreadError(error instanceof Error ? error.message : 'Could not load the conversation.');
    }
  }, [selected]);

  useEffect(() => {
    void loadData();
    return () => dataRequest.current?.abort();
  }, [loadData]);

  useEffect(() => {
    setThreadError('');
    void loadThread();
    return () => threadRequest.current?.abort();
  }, [loadThread]);

  const refresh = useCallback(async () => {
    await Promise.all([loadData(), loadThread()]);
  }, [loadData, loadThread]);

  useEventSource(data?.profile.displayName ? '/api/workspace/stream' : null, refresh, refresh, true, setConnection);

  useEffect(() => {
    if (connection !== 'reconnecting') return;
    const interval = setInterval(() => { if (!document.hidden) void refresh(); }, 8000);
    return () => clearInterval(interval);
  }, [connection, refresh]);

  useEffect(() => {
    if (!staff) setTab(0);
  }, [staff]);

  function chooseConversation(id: string) {
    window.history.replaceState(null, '', `${window.location.pathname}?chat=${encodeURIComponent(id)}`);
  }

  function switchView(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const destination = event.currentTarget.href;
    if (destination !== window.location.href) window.history.pushState(null, '', destination);
  }

  async function newConversation(fromGuest = false) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { id } = await workspaceApi<{ id: string }>('/conversations', { method: 'POST', body: { fromGuest } });
      chooseConversation(id);
      await loadData();
    } catch (error) {
      await loadData();
      setError(error instanceof Error ? error.message : 'Could not open a conversation.');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (busy) return;
    setBusy(true);
    try {
      await workspaceApi('/auth/sign-out', { method: 'POST', body: {} });
      router.replace('/workspace/sign-in');
      router.refresh();
    } catch {
      setBusy(false);
      setError('Could not sign out. Try again.');
    }
  }

  const query = selected ? `?chat=${encodeURIComponent(selected)}` : '';
  const conversations = data ? [...data.conversations].sort((a, b) => Number(b.mode === 'requested') - Number(a.mode === 'requested')) : [];
  const ready = Boolean(data?.profile.displayName);
  const chat = data && (
    <div className="workspace-chat-grid">
      <aside className="workspace-card workspace-inbox" aria-label="Conversations">
        <div className="workspace-heading-row">
          <h2>{staff ? 'Conversation inbox' : 'Your conversations'}</h2>
          {!staff && <button type="button" className="workspace-button" disabled={busy} onClick={() => newConversation()}>New chat</button>}
        </div>
        {conversations.length === 0 && <p>{staff ? 'Start a chat in Student View to see it here.' : 'Start a conversation to try your sources.'}</p>}
        <ul>
          {conversations.map((conversation) => (
            <li key={conversation.id}>
              <button type="button" className="workspace-inbox-item" aria-pressed={selected === conversation.id}
                onClick={() => chooseConversation(conversation.id)}>
                <strong>{conversation.title}</strong>
                <small>{statusLabel[conversation.mode]} · {formatRelativeTime(conversation.updatedAt)}</small>
              </button>
            </li>
          ))}
        </ul>
        {!staff && (
          <details className="workspace-import">
            <summary>Bring a guest chat</summary>
            <p>Copy the latest public chat from this browser into your workspace.</p>
            <button type="button" className="workspace-button" disabled={busy} onClick={() => newConversation(true)}>Copy latest guest chat</button>
          </details>
        )}
      </aside>
      {threadError
        ? <section className="workspace-card"><p role="alert">{threadError}</p>
          <button type="button" className="workspace-button" onClick={loadThread}>Retry</button></section>
        : thread?.conversation.id === selected
          ? <WorkspaceChat key={`${staff}-${selected}`} thread={thread} staff={staff} reload={refresh} />
          : <section className="workspace-card"><p role="status">{selected ? 'Loading conversation…' : 'No conversation selected.'}</p></section>}
    </div>
  );

  return (
    <>
      <header className="workspace-bar">
        <Link href="/" className="workspace-brand"><span className="desk-mark" aria-hidden="true" />Uni Desk</Link>
        {ready && (
          <nav className="workspace-actions" aria-label="Workspace views">
            <a href={`/workspace${query}`} aria-current={staff ? undefined : 'page'} onClick={switchView}>Student View</a>
            <a href={`/workspace/staff${query}`} aria-current={staff ? 'page' : undefined} onClick={switchView}>Staff View</a>
          </nav>
        )}
        <div className="workspace-actions workspace-account">
          <ThemeToggle />
          <button type="button" className="workspace-button" disabled={busy} onClick={signOut}>Sign out</button>
        </div>
      </header>
      <main className="workspace-content">
        <header className="workspace-heading-row workspace-main-heading">
          <div>
            <h1>Demo Workspace</h1>
            {ready && <p>{staff ? 'Staff View' : 'Student View'} · {data?.profile.displayName}</p>}
          </div>
          {ready && (
            <div className="workspace-actions">
              <span className="workspace-muted" role="status">
                {connection === 'live' ? 'Live updates' : connection === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
              </span>
              <button type="button" className="workspace-button" onClick={refresh}>Refresh</button>
            </div>
          )}
        </header>
        {error && <div className="workspace-error" role="alert">{error}</div>}
        {!data && !error && <RouteLoading>Loading workspace…</RouteLoading>}
        {!data && error && <button type="button" className="workspace-button" onClick={loadData}>Retry</button>}
        {data && !ready && <WorkspaceProfile profile={data.profile} onSave={setData} />}
        {data && ready && (staff ? (
          <>
            <TabList id={tabsId} label="Staff sections" labels={staffTabs} selected={tab} onSelect={setTab} />
            <TabPanel id={tabsId} index={0} selected={tab}>{tab === 0 && chat}</TabPanel>
            <TabPanel id={tabsId} index={1} selected={tab}>{tab === 1 && <WorkspaceSources sources={data.sources} onUpdate={loadData} />}</TabPanel>
            <TabPanel id={tabsId} index={2} selected={tab}>{tab === 2 && <WorkspaceLeads />}</TabPanel>
            <TabPanel id={tabsId} index={3} selected={tab}>
              {tab === 3 && <WorkspaceProfile profile={data.profile} onSave={setData} />}
            </TabPanel>
          </>
        ) : chat)}
      </main>
    </>
  );
}
