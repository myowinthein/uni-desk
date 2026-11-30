'use client';

import { memo, type Ref, type UIEventHandler } from 'react';
import Link from 'next/link';
import { ExternalReferenceIcon, ReferenceMarkdown } from '@/app/components/ReferenceMarkdown';
import { DEMO_CAMPUS, demoStarterQuestions } from '@/lib/demo-admissions';
import type { SessionMessage, SessionMode } from '@/lib/types';

const roleLabel: Record<SessionMessage['role'], string> = {
  guest: 'You',
  ai: 'Uni Desk · AI assistant',
  admin: 'Support',
};
const typingLabel = 'Support is typing';

interface MessageListProps {
  messages: SessionMessage[];
  mode: SessionMode;
  pendingStatus: 'typing' | 'thinking' | null;
  historyRef: Ref<HTMLDivElement>;
  onHistoryScroll: UIEventHandler<HTMLDivElement>;
  onPrompt?: (prompt: string) => void;
}

export const MessageList = memo(function MessageList({
  messages, mode, pendingStatus, historyRef, onHistoryScroll, onPrompt,
}: MessageListProps) {
  const showWelcome = messages.length === 0 && mode === 'ai' && !pendingStatus;

  return (
    <>
      {mode === 'requested' && (
        <div
          style={{
            flexShrink: 0,
            background: 'var(--requested-bg)',
            borderBottom: '1px solid var(--requested-br)',
            padding: '8px 20px',
            fontSize: 13,
            color: 'var(--requested-text)',
            textAlign: 'center',
          }}
        >
          Waiting for a support agent to join…
          {' '}<Link href="/profile">Add contact details (optional)</Link>
        </div>
      )}
      {mode === 'human' && (
        <div
          style={{
            flexShrink: 0,
            background: 'var(--success-bg)',
            borderBottom: '1px solid var(--success-br)',
            padding: '8px 20px',
            fontSize: 13,
            color: 'var(--success-text)',
            textAlign: 'center',
          }}
        >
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

      <div role="status" className="sr-only">{pendingStatus === 'typing' ? typingLabel : ''}</div>
      <div
        ref={showWelcome ? undefined : historyRef}
        onScroll={showWelcome ? undefined : onHistoryScroll}
        className="desk-history"
      >
        {showWelcome && (
          <section className="desk-welcome" aria-labelledby="guest-chat-title">
            <span className="desk-mark" aria-hidden="true" />
            <h1 id="guest-chat-title">What would you like to know?</h1>
            <p>Try the fictional {DEMO_CAMPUS} or ask about a real university.</p>
            <p className="desk-demo-note">Staff can review demo chats. Leave out personal details.</p>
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
            key={`${msg.timestamp}-${msg.role}`}
            className="desk-message-row"
            data-role={msg.role}
          >
            <div className="chat-message desk-message">
              <div className="desk-message-role">
                {msg.role === 'ai' && <span className="desk-mark" aria-hidden="true" />}
                {roleLabel[msg.role]}
              </div>
              {msg.role === 'ai' || msg.role === 'admin' ? (
                <div className="md-body">
                  <ReferenceMarkdown>{msg.text}</ReferenceMarkdown>
                </div>
              ) : (
                msg.text
              )}
              {!!msg.sources?.length && (
                <details className="desk-answer-sources">
                  <summary>Sources ({msg.sources.length})</summary>
                  <ul>
                    {msg.sources.map((source) => source.kind === 'sample' ? (
                      <li key={source.id}>
                        <strong>[{source.id}] {source.title}</strong>
                        <p>{source.excerpt}</p>
                      </li>
                    ) : (
                      <li key={source.url}>
                        <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title} <ExternalReferenceIcon /></a>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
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
