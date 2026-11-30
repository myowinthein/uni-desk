'use client';

import { useState, useEffect, useRef, useCallback, useContext } from 'react';
import { useRouter } from 'next/navigation';
import { ReferenceMarkdown } from '@/app/components/ReferenceMarkdown';
import { AnswerSources } from '@/app/chat/components/AnswerSources';
import { ConversationSummary } from '@/app/chat/components/ConversationSummary';
import { useMessageScroll } from '@/app/chat/components/use-message-scroll';
import type { SessionMessage, SessionMode } from '@/lib/types';
import { toolbarBtnStyle } from '@/lib/ui-styles';
import { useEventSource } from '@/lib/use-event-source';
import { MessageLengthHint } from '@/app/components/MessageLengthHint';
import { messageTooLong } from '@/lib/message-limits';
import { AdminWorkspaceContext, staffModeLabel } from '../../workspace';

export default function AdminSessionPage({ params }: { params: { id: string } }) {
  return <AdminThread key={params.id} id={params.id} />;
}

function AdminThread({ id }: { id: string }) {
  const router = useRouter();
  const workspace = useContext(AdminWorkspaceContext);
  const session = workspace?.sessions.find((item) => item.id === id);
  const [messages, setMessages] = useState<SessionMessage[]>([]);
  const [snapshotState, setSnapshotState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [mode, setMode] = useState<SessionMode>('ai');
  const [inputText, setInputText] = useState('');
  const [composing, setComposing] = useState(false);
  const [sending, setSending] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const { historyRef, onHistoryScroll, followLatest } = useMessageScroll(id, messages);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastTypingSentRef = useRef(0);
  const snapshotRequest = useRef<AbortController | null>(null);
  const historyRevision = useRef(0);

  const fetchSession = useCallback(async () => {
    snapshotRequest.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    snapshotRequest.current = controller;
    const revision = historyRevision.current;
    try {
      const res = await fetch(`/api/admin/sessions/${id}`, { signal, cache: 'no-store' });
      if (signal.aborted) return;
      if (res.status === 401) { router.push('/admin/login'); return; }
      if (!res.ok) throw new Error('Could not load this conversation');
      const data = await res.json();
      if (signal.aborted || historyRevision.current !== revision) return;
      setMessages(data.messages);
      setMode(data.mode);
      setSnapshotState('ready');
    } catch (err) {
      if (!signal.aborted && historyRevision.current === revision) {
        setSnapshotState('error');
        console.error('Failed to fetch session', err);
      }
    } finally {
      if (snapshotRequest.current === controller) snapshotRequest.current = null;
    }
  }, [id, router]);

  useEffect(() => {
    void fetchSession();
    return () => snapshotRequest.current?.abort();
  }, [fetchSession]);

  useEventSource(`/api/admin/sessions/${id}/stream`, (e) => {
    try {
      const data = JSON.parse(e.data);
      if (data.typing) return;
      historyRevision.current += 1;
      setMessages(data.messages);
      setMode(data.mode);
      setSnapshotState('ready');
    } catch (err) { console.error('SSE parse error', err); }
  }, fetchSession);

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputText(e.target.value);
    const ta = e.target;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
    if (mode === 'human') {
      const now = Date.now();
      if (now - lastTypingSentRef.current > 1500) {
        lastTypingSentRef.current = now;
        fetch(`/api/admin/sessions/${id}/typing`, { method: 'POST' });
      }
    }
  };

  const sendMessage = async () => {
    const text = inputText.trim();
    if (!text || sending || mode !== 'human') return;
    if (messageTooLong(text)) {
      textareaRef.current?.focus();
      return;
    }
    followLatest();
    setSending(true);
    setInputText('');
    setActionError(null);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
    try {
      const res = await fetch(`/api/admin/sessions/${id}/message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) {
        setInputText(inputText);
        setActionError('Failed to send message. Please try again.');
      }
    } catch {
      setInputText(inputText);
      setActionError('Network error. Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const takeOver = async () => {
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/sessions/${id}/join`, { method: 'POST' });
      if (!res.ok) setActionError('Failed to take over session. Please try again.');
    } catch {
      setActionError('Network error. Failed to take over session.');
    }
  };

  const handBack = async () => {
    setActionError(null);
    try {
      const res = await fetch(`/api/admin/sessions/${id}/leave`, { method: 'POST' });
      if (!res.ok) setActionError('Failed to hand back to AI. Please try again.');
    } catch {
      setActionError('Network error. Failed to hand back to AI.');
    }
  };

  const summarize = async () => {
    if (summarizing) return;
    setSummarizing(true);
    setSummary(null);
    try {
      const res = await fetch(`/api/session/${id}/summary`);
      if (!res.ok) throw new Error('Failed');
      const data = await res.json();
      setSummary(data.summary);
    } catch {
      setSummary('Could not generate summary. Please try again.');
    } finally {
      setSummarizing(false);
    }
  };

  const roleLabel: Record<SessionMessage['role'], string> = {
    guest: 'Guest', ai: 'Uni Desk · AI assistant', admin: 'You · Staff',
  };

  return (
    <main className="staff-thread">
      <header className="staff-thread-header" data-mode={snapshotState === 'ready' ? mode : undefined}>
        <div>
          <h1>{session?.title || 'Conversation'}</h1>
          {mode === 'requested'
            ? <p className="staff-thread-request">Guest requested staff support</p>
            : <p>{session?.name || 'Guest'} · #{id.slice(0, 8)}</p>}
        </div>
        {snapshotState === 'ready' && (mode === 'requested'
          ? <button type="button" onClick={takeOver} className="staff-button staff-accept">Accept &amp; join</button>
          : <span className="staff-status" data-mode={mode}>{staffModeLabel[mode]}</span>)}
      </header>

      <div ref={historyRef} onScroll={onHistoryScroll} className="staff-thread-history">
        <div className="staff-thread-messages">
          {snapshotState === 'loading' && <p className="staff-inbox-state" role="status">Loading conversation…</p>}
          {snapshotState === 'error' && (
            <div className="staff-inbox-state" role="alert">
              <p>Could not refresh this conversation.</p>
              <button type="button" className="staff-button" onClick={fetchSession}>Retry</button>
            </div>
          )}
          {snapshotState === 'ready' && messages.length === 0 && <p className="staff-inbox-state">No messages yet.</p>}
          {messages.map((msg) => (
            <div key={`${msg.timestamp}-${msg.role}`} className="staff-thread-row" data-role={msg.role}>
              <div className="chat-message desk-message">
                <div className="desk-message-role">
                  {msg.role === 'ai' && <span className="desk-mark" aria-hidden="true" />}
                  {roleLabel[msg.role]}
                </div>
                {msg.role === 'ai' ? (
                  <div className="md-body"><ReferenceMarkdown>{msg.text}</ReferenceMarkdown></div>
                ) : msg.text}
                <AnswerSources sources={msg.sources} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {summary !== null && <ConversationSummary summary={summary} onClose={() => setSummary(null)} />}

      <div className="desk-composer staff-composer">
        {actionError && <p className="admin-action-error" role="alert">{actionError}</p>}
        {/* Textarea + Send */}
        <div className="staff-reply-row">
          <textarea
            ref={textareaRef}
            placeholder={mode === 'human' ? 'Reply to guest…' : 'Take over to reply'}
            value={inputText}
            aria-label="Reply as admin"
            aria-describedby="staff-reply-keys admin-message-limit"
            aria-invalid={!composing && messageTooLong(inputText) || undefined}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={() => setComposing(false)}
            onChange={handleTextareaChange}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendMessage(); }
            }}
            disabled={sending || mode !== 'human'}
            rows={1}
            style={{
              flex: 1, padding: '10px 14px', fontSize: 14,
              minWidth: 0, border: '1px solid var(--field-border)', borderRadius: 8,
              resize: 'none', fontFamily: 'inherit',
              lineHeight: 1.5, minHeight: 42, maxHeight: 120, overflowY: 'auto',
              color: 'var(--text)', background: mode !== 'human' ? 'var(--bg-surface)' : 'var(--bg)',
            }}
          />
          <button
            onClick={sendMessage}
            disabled={sending || !inputText.trim() || mode !== 'human'}
            className="desk-primary"
          >
            Send
          </button>
        </div>

        <span id="staff-reply-keys" className="sr-only">Press Enter to send. Use Shift and Enter for a new line.</span>
        <MessageLengthHint id="admin-message-limit" value={inputText} composing={composing} />

        {/* Toolbar */}
        <div className="chat-toolbar">
          <button
            onClick={summarize}
            disabled={summarizing || !messages.length}
            style={{ ...toolbarBtnStyle, opacity: summarizing ? 0.6 : 1, cursor: summarizing ? 'not-allowed' : 'pointer' }}
          >
            {summarizing ? (
              <>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="animate-spin" aria-hidden="true">
                  <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                </svg>
                Summarizing…
              </>
            ) : (
              <>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="8" y1="6" x2="21" y2="6" />
                  <line x1="8" y1="12" x2="21" y2="12" />
                  <line x1="8" y1="18" x2="21" y2="18" />
                  <line x1="3" y1="6" x2="3.01" y2="6" />
                  <line x1="3" y1="12" x2="3.01" y2="12" />
                  <line x1="3" y1="18" x2="3.01" y2="18" />
                </svg>
                Summary
              </>
            )}
          </button>
          {snapshotState === 'ready' && mode === 'ai' && (
            <button onClick={takeOver} style={toolbarBtnStyle}>
              Take over chat
            </button>
          )}
          {mode === 'human' && (
            <button onClick={handBack} style={toolbarBtnStyle}>
              Hand back to AI
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
