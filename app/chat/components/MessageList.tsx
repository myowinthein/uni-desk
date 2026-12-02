'use client';

import { memo, type Ref, type UIEventHandler } from 'react';
import Link from 'next/link';
import { ReferenceMarkdown } from '@/app/components/ReferenceMarkdown';
import { ChatMessageIdentity } from './ChatMessageIdentity';
import { AnswerSources } from './AnswerSources';
import { DISCOVER_UNI_QUESTIONS } from '@/lib/workspace/discover-uni';
import { COLLEGE_SCORECARD_QUESTION } from '@/lib/workspace/college-scorecard';

import type { SessionMessage, SessionMode } from '@/lib/types';

const guestStarterQuestions = [...DISCOVER_UNI_QUESTIONS.slice(0, 2), COLLEGE_SCORECARD_QUESTION];

const typingLabel = 'Support is typing';

interface MessageListProps {
  messages: (SessionMessage & { id?: string; kind?: 'summary' })[];
  mode: SessionMode;
  pendingStatus: 'typing' | 'thinking' | null;
  historyRef: Ref<HTMLDivElement>;
  onHistoryScroll: UIEventHandler<HTMLDivElement>;
  staffHref?: string;
  starterQuestions?: readonly string[];
  onPrompt?: (prompt: string) => void;
}

export const MessageList = memo(function MessageList({
  messages, mode, pendingStatus, historyRef, onHistoryScroll, staffHref, starterQuestions = guestStarterQuestions, onPrompt,
}: MessageListProps) {
  const showWelcome = messages.length === 0 && mode === 'ai' && !pendingStatus;

  return (
    <>
      {mode === 'requested' && (
        <div className="desk-banner" data-tone="requested">
          {staffHref
            ? <><Link href={staffHref}>Open Staff View</Link> to accept this request.</>
            : 'Waiting for a support agent to join…'}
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
            <p>{staffHref ? 'Ask about a program in your workspace sources.' : 'Start with the UK course or U.S. college samples, or ask about another university.'}</p>
            <p className="desk-demo-note">The site owner can review demo chats. Leave out personal details.</p>
            {onPrompt && starterQuestions.length > 0 && (
              <ul className="desk-prompts">
                {starterQuestions.map((prompt) => (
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
            <div className={msg.kind === 'summary' ? 'desk-saved-summary' : 'chat-message desk-message'}>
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
