import type { WorkspaceSheet } from '@/lib/workspace/contracts';
import { formatDate } from '@/lib/format';
import { ExternalReferenceIcon } from './ExternalReferenceIcon';
import { SourcePreviewMarkdown } from './SourcePreviewMarkdown';

export function WebsiteOriginalPageLink({ url }: { url: string }) {
  return <a className="website-import-open-page website-import-open-page-inline" href={url}
    aria-label="View original page" title="View original page">
    <ExternalReferenceIcon />
  </a>;
}

export function WebsiteSourceTitle({ title, url }: { title: string; url: string }) {
  const label = title.trim();
  const lastWord = label.match(/\S+$/)?.[0] ?? '';
  const firstWords = label.slice(0, label.length - lastWord.length);

  return <span className="website-source-title">
    {firstWords}<span className="website-title-end">
      <span>{lastWord}</span>
      <WebsiteOriginalPageLink url={url} />
    </span>
  </span>;
}

export function WebsiteSourceMetadata({ fetchedAt }: { fetchedAt: string }) {
  const date = formatDate(fetchedAt, { year: 'numeric', month: 'short', day: 'numeric' });
  return <>Web page{date && <> · Last fetched <time dateTime={fetchedAt}>{date}</time></>}</>;
}

export function WebsiteSourceText({ sheets }: { sheets: WorkspaceSheet[] }) {
  const text = sheets.flatMap(sheet => sheet.rows.map(row => row[sheet.headers.indexOf('Content')] ?? '')).join('\n\n');
  return <div className="source-preview-scroll md-body" role="region" aria-label="Extracted website text" tabIndex={0}>
    <SourcePreviewMarkdown>{text}</SourcePreviewMarkdown>
  </div>;
}
