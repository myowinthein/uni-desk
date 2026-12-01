'use client';

import { memo, type Ref, type UIEventHandler } from 'react';
import Link from 'next/link';
import { ReferenceMarkdown } from '@/app/components/ReferenceMarkdown';
import { ChatMessageIdentity } from './ChatMessageIdentity';
import { AnswerSources } from './AnswerSources';
import { DEMO_CAMPUS, demoStarterQuestions } from '@/lib/demo-admissions';
import type { SessionMessage, SessionMode } from '@/lib/types';

const typingLabel = 'Support is typing';

interface MessageListProps {
  messages: (SessionMessage & { id?: string; kind?: 'summary' })[];
  mode: SessionMode;
  pendingStatus: 'typing' | 'thinking' | null;
  historyRef: Ref<HTMLDivElement>;
  onHistoryScroll: UIEventHandler<HTMLDivElement>;
  staffHref?: string;
  onPrompt?: (prompt: string) => void;
}

export const MessageList = memo(function MessageList({
  messages, mode, pendingStatus, historyRef, onHistoryScroll, staffHref, onPrompt,
}: MessageListProps) {
  const showWelcome = messages.length === 0 && mode === 'ai' && !pendingStatus;

  return (
    <>
      {mode === 'requested' && (
        <div className="desk-banner" data-tone="requested">
          Waiting for a support agent to join…
          {staffHref && <> <Link href={staffHref}>Open Staff View</Link> to accept the request.</>}
        </div>
      )}
      {mode === 'human' && (
        <div className="desk-banner" data-tone="human">
          You are now chatting with a support agent.
        </div>
      )}
      {mode === 'ended' && (
        <div
          style={{
            flexShrink: 0,
            background: 'var(--bg-surface)',
            borderBottom: '1px solid var(--border)',
            padding: '8px 20px',
            fontSize: 13,
            color: 'var(--text-4)',
            textAlign: 'center',
          }}
        >
          This conversation has ended.
        </div>
      )}

      <div role="status" className="sr-only">{pendingStatus === 'typing' ? typingLabel : pendingStatus === 'thinking' ? 'AI is preparing a reply' : ''}</div>
      <div
        ref={showWelcome ? undefined : historyRef}
        onScroll={showWelcome ? undefined : onHistoryScroll}
        className="desk-history"
      >
        {showWelcome && (
          <section className="desk-welcome" aria-labelledby="guest-chat-title">
            <span className="desk-mark" aria-hidden="true" />
            <h1 id="guest-chat-title">What would you like to know?</h1>
            <p>{staffHref ? 'Ask about a program in your workspace sources.' : `Try the fictional ${DEMO_CAMPUS} or ask about a real university.`}</p>
            <p className="desk-demo-note">The site owner can review demo chats. Leave out personal details.</p>
            {onPrompt && (
              <ul className="desk-prompts">
                {demoStarterQuestions.map((prompt) => (
                  <li key={prompt}>
                    <button type="button" onClick={() => onPrompt(prompt)}>{prompt}<span aria-hidden="true">→</span></button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {messages.map((msg) => (
          <div
            key={msg.clientMessageId || msg.id || `${msg.timestamp}-${msg.role}`}
            className="desk-message-row"
            data-role={msg.kind ?? msg.role}
          >
            <div className="chat-message desk-message">
              {msg.kind === 'summary' ? <div className="desk-message-role">Conversation summary</div>
                : <ChatMessageIdentity role={msg.role} />}
              {msg.role === 'ai' || msg.role === 'admin' ? (
                <div className="md-body">
                  <ReferenceMarkdown>{msg.text}</ReferenceMarkdown>
                </div>
              ) : (
                msg.text
              )}
              <AnswerSources sources={msg.sources} />
            </div>
          </div>
        ))}

        {pendingStatus === 'typing' && (
          <div className="chat-typing" aria-hidden="true">
            {typingLabel}
            <span className="chat-typing-dots">
              {[0, 200, 400].map((delay) => (
                <span key={delay} className="animate-pulse typing-dot" style={{ animationDelay: `${delay}ms` }} />
              ))}
            </span>
          </div>
        )}

        {pendingStatus === 'thinking' && (
          <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
            <div
              style={{
                maxWidth: 520,
                padding: '10px 14px',
                borderRadius: 10,
                fontSize: 15,
                background: 'var(--bg)',
                border: '1px solid var(--border)',
                color: 'var(--text-4)',
              }}
            >
              <div style={{ fontSize: 11, color: 'var(--text-4)', marginBottom: 4 }}>AI</div>
              Thinking…
            </div>
          </div>
        )}
      </div>
    </>
  );
});
