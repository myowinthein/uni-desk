'use client';

import { useRef, useState } from 'react';
import type { WorkspaceSheet } from '@/lib/workspace/contracts';
import { SourcePreviewMarkdown } from './SourcePreviewMarkdown';

export function PdfSourcePreview({ sheets }: { sheets: WorkspaceSheet[] }) {
  const [pageIndex, setPageIndex] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const page = Math.min(pageIndex, sheets.length - 1);
  const sheet = sheets[page];
  if (!sheet) return <p>No PDF pages were found.</p>;

  const content = sheet.headers.indexOf('Content');
  const text = sheet.rows.map(row => row[content]).join('\n\n');

  function changePage(next: number) {
    if (scroll.current) scroll.current.scrollTop = 0;
    setPageIndex(next);
  }

  return (
    <>
      <div ref={scroll} className="source-preview-scroll source-pdf-text md-body" role="region" aria-label="Extracted PDF text" tabIndex={0}>
        {text ? <SourcePreviewMarkdown>{text}</SourcePreviewMarkdown> : <p>No text was extracted from this page.</p>}
      </div>
      {sheets.length > 1 && <div className="workspace-actions workspace-pagination" role="group" aria-label="PDF pages">
        <button type="button" className="workspace-button" disabled={page === 0} onClick={() => changePage(page - 1)}>Previous</button>
        <span role="status">Page {page + 1} of {sheets.length}</span>
        <button type="button" className="workspace-button" disabled={page + 1 === sheets.length} onClick={() => changePage(page + 1)}>Next</button>
      </div>}
    </>
  );
}
