'use client';

import { useState } from 'react';
import type { WorkspaceSheet } from '@/lib/workspace/contracts';
import { SourcePreviewMarkdown } from './SourcePreviewMarkdown';

export function PdfSourcePreview({ sheets, buttonClassName }: { sheets: WorkspaceSheet[]; buttonClassName: string }) {
  const [page, setPage] = useState(0);
  const sheet = sheets[page];
  if (!sheet) return <p>No PDF pages were found.</p>;

  const content = sheet.headers.indexOf('Content');
  const text = sheet.rows.map(row => row[content]).join('\n\n');
  return (
    <>
      <div className="source-pdf-pages" role="group" aria-label="PDF pages">
        <button type="button" className={buttonClassName} disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
        <span role="status">Page {page + 1} of {sheets.length}</span>
        <button type="button" className={buttonClassName} disabled={page + 1 === sheets.length} onClick={() => setPage(page + 1)}>Next</button>
      </div>
      <div className="source-preview-scroll md-body" role="region" aria-label="Extracted PDF text" tabIndex={0}>
        {text ? <SourcePreviewMarkdown>{text}</SourcePreviewMarkdown> : <p>No text was extracted from this page.</p>}
      </div>
    </>
  );
}
