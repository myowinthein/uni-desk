'use client';

import { memo } from 'react';
import { ReferenceMarkdown } from '@/app/components/ReferenceMarkdown';
import type { SessionMessage, SessionMode } from '@/lib/types';
import { useMessageScroll } from './use-message-scroll';

const roleLabel: Record<SessionMessage['role'], string> = {
  guest: 'You',
  ai: 'AI',
  admin: 'Support',
};

interface MessageListProps {
  messages: SessionMessage[];
  mode: SessionMode;
  isLoading: boolean;
  adminTyping: boolean;
}

export const MessageList = memo(function MessageList({ messages, mode, isLoading, adminTyping }: MessageListProps) {
  const historyRef = useMessageScroll(messages, isLoading);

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

      <div
        ref={historyRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: 24,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
        }}
      >
        {messages.map((msg) => (
          <div
            key={`${msg.timestamp}-${msg.role}`}
            style={{ display: 'flex', justifyContent: msg.role === 'guest' ? 'flex-end' : 'flex-start' }}
          >
            <div
              className="chat-message"
              style={{
                padding: '10px 14px',
                borderRadius: 10,
                fontSize: 15,
                lineHeight: 1.5,
                background:
                  msg.role === 'guest' ? 'var(--msg-self)'
                  : msg.role === 'admin' ? 'var(--accent-bg)'
                  : 'var(--bg)',
                border:
                  msg.role === 'guest' ? 'none'
                  : msg.role === 'admin' ? '1px solid var(--accent-br)'
                  : '1px solid var(--border)',
                color: 'var(--text)',
              }}
            >
              <div style={{ fontSize: 11, color: 'var(--text-4)', marginBottom: 4 }}>
                {roleLabel[msg.role]}
              </div>
              {msg.role === 'ai' || msg.role === 'admin' ? (
                <div className="md-body">
                  <ReferenceMarkdown>{msg.text}</ReferenceMarkdown>
                </div>
              ) : (
                msg.text
              )}
            </div>
          </div>
        ))}

        {adminTyping && mode === 'human' && (
          <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 10,
                fontSize: 15,
                background: 'var(--accent-bg)',
                border: '1px solid var(--accent-br)',
                color: 'var(--text-4)',
              }}
            >
              <div style={{ fontSize: 11, color: 'var(--text-4)', marginBottom: 6 }}>Support</div>
              <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                {[0, 200, 400].map((delay) => (
                  <span
                    key={delay}
                    className="animate-pulse typing-dot"
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: '50%',
                      background: '#93c5fd',
                      display: 'inline-block',
                      animationDelay: `${delay}ms`,
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {isLoading && mode === 'ai' && (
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
