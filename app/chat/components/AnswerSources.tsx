'use client';

import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
import type { AnswerSource } from '@/lib/types';

export function AnswerSources({ sources }: { sources?: AnswerSource[] }) {
  if (!sources?.length) return null;

  return (
    <details className="desk-answer-sources">
      <summary>Sources ({sources.length})</summary>
      <ul>
        {sources.map((source) => source.kind !== 'web' ? (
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
  );
}
