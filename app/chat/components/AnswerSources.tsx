'use client';

import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
import { formatAnswerSourceTitle } from '@/lib/answer-sources';
import { isDiscoverUniCourseUrl } from '@/lib/workspace/discover-uni';
import type { AnswerSource } from '@/lib/types';
import { publicHttpsUrl } from '@/lib/website-source';

export function AnswerSources({ sources }: { sources?: AnswerSource[] }) {
  if (!sources?.length) return null;

  return (
    <details className="desk-answer-sources">
      <summary>Sources ({sources.length})</summary>
      <ul>
        {sources.map((source) => source.kind !== 'web' ? (
          <li key={source.id}>
            <strong>[{source.id}] {formatAnswerSourceTitle(source)}</strong>
            <p>{source.excerpt}</p>
            {source.sourceUrl && publicHttpsUrl(source.sourceUrl) &&
              <a href={source.sourceUrl} target="_blank" rel="noopener noreferrer">View original page <ExternalReferenceIcon /></a>}
            {source.courseUrl && isDiscoverUniCourseUrl(source.courseUrl) &&
              <a href={source.courseUrl} target="_blank" rel="noopener noreferrer">View course on Discover Uni <ExternalReferenceIcon /></a>}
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
