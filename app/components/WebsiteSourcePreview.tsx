import type { WorkspaceSheet } from '@/lib/workspace/contracts';
import type { WebsiteSource } from '@/lib/website-source';
import { formatDate } from '@/lib/format';
import { ExternalReferenceIcon } from './ExternalReferenceIcon';
import { ReferenceMarkdown } from './ReferenceMarkdown';

export function WebsiteSourceTitle({ title, url }: { title: string; url: string }) {
  const label = title.trim();
  const lastWord = label.match(/\S+$/)?.[0] ?? '';
  const firstWords = label.slice(0, label.length - lastWord.length);

  return <span className="website-source-title">
    {firstWords}<span className="website-title-end">
      <span>{lastWord}</span>
      <a className="website-import-open-page website-import-open-page-inline" href={url}
        aria-label="View original page" title="View original page">
        <ExternalReferenceIcon />
      </a>
    </span>
  </span>;
}

export function WebsiteSourceHeading({ id, title, website }: { id: string; title: string; website: WebsiteSource }) {
  return <div className="source-preview-title website-source-heading">
    <h2 id={id} aria-label={title.trim()}>
      <WebsiteSourceTitle title={title} url={website.url} />
    </h2>
    <p className="website-import-muted">
      Last fetched <time dateTime={website.fetchedAt}>{formatDate(website.fetchedAt, { year: 'numeric', month: 'short', day: 'numeric' })}</time>
    </p>
  </div>;
}

export function WebsiteSourceText({ sheets }: { sheets: WorkspaceSheet[] }) {
  const text = sheets.flatMap(sheet => sheet.rows.map(row => row[sheet.headers.indexOf('Content')] ?? '')).join('\n\n');
  return <div className="website-source-text md-body" role="region" aria-label="Extracted website text" tabIndex={0}>
    <ReferenceMarkdown sourcePreview>{text}</ReferenceMarkdown>
  </div>;
}
