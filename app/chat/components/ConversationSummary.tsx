'use client';

import { useId } from 'react';
import { ReferenceMarkdown } from '@/app/components/ReferenceMarkdown';

export function ConversationSummary({ summary, onClose }: { summary: string; onClose: () => void }) {
  const headingId = useId();

  return (
    <div className="chat-summary">
      <div className="chat-summary-header">
        <h2 id={headingId}>Conversation Summary</h2>
        <button type="button" aria-label="Close summary" onClick={onClose}>×</button>
      </div>
      <div className="md-body chat-summary-body" role="region" aria-labelledby={headingId} tabIndex={0}>
        <ReferenceMarkdown>{summary}</ReferenceMarkdown>
      </div>
    </div>
  );
}
