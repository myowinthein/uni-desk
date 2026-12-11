'use client';

import { useId, useRef, useState, type ReactNode, type Ref } from 'react';
import { ExternalReferenceIcon } from './ExternalReferenceIcon';
import { fieldExamples } from './field-examples';
import { PendingButton } from './PendingButton';
import { RouteLoading } from './RouteLoading';
import { SourceInfo } from './SourceInfo';
import { SourceRowExport, type SourcePreviewEntry, type SourceSheetLoader } from './SourcePreview';
import type { WebsiteRefreshTarget } from './WebsiteImporter';
import { WebsiteSourceMetadata } from './WebsiteSourcePreview';
import {
  CATALOG_MAX_SPREADSHEET_REQUEST_BYTES, SOURCE_FILENAME_MAX_LENGTH,
  WORKSPACE_MAX_PDF_BYTES, WORKSPACE_MAX_PDF_PAGES, WORKSPACE_MAX_SOURCES, WORKSPACE_MAX_SOURCE_ROWS,
  WORKSPACE_MAX_UPLOAD_BYTES, WORKSPACE_PDF_PAGE_BUDGET, isWorkspacePdf,
} from '@/lib/workspace/contracts';
import { COLLEGE_SCORECARD_SAMPLE_NAME } from '@/lib/workspace/college-scorecard';
import { DISCOVER_UNI_SAMPLE_NAME } from '@/lib/workspace/discover-uni';

const sampleSourceNotes = new Map([
  [DISCOVER_UNI_SAMPLE_NAME, <p>
    Discover Uni contains 36 courses selected and reformatted on 2 December 2026 from the <a href="https://www.hesa.ac.uk/data-and-analysis/discover-uni-dataset">HESA Discover Uni dataset <ExternalReferenceIcon /></a> under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0 <ExternalReferenceIcon /></a>. Follow the course links for current fees and entry requirements.
  </p>],
  [COLLEGE_SCORECARD_SAMPLE_NAME, <p>
    This sample comes from the{' '}
    <a href="https://collegescorecard.ed.gov/data/">2 November 2026 U.S. College Scorecard release <ExternalReferenceIcon /></a>.
    The year and group of students covered can vary by measure.
  </p>],
]);

function SampleSourceInfo({ filename }: { filename: string }) {
  const note = sampleSourceNotes.get(filename);
  return note ? <SourceInfo label={`About ${filename}`}>{note}</SourceInfo> : null;
}

const uploadProgress = {
  pdf: 'Processing PDF…',
  spreadsheet: 'Processing spreadsheet…',
  read: 'Reading spreadsheet…',
  upload: 'Uploading…',
};

export type SourceUploadPhase = keyof typeof uploadProgress;

export function SourceUploadCard({ description, scope, pdfAvailable, disabled, pending, fileError, uploadError,
  onChooseFile, onUpload, onImportWebsite }: {
  description: string;
  scope: 'catalog' | 'workspace';
  pdfAvailable: boolean;
  disabled: boolean;
  pending?: SourceUploadPhase;
  fileError: string;
  uploadError?: string;
  onChooseFile: () => void;
  onUpload: (file: File) => Promise<void>;
  onImportWebsite?: () => void;
}) {
  const heading = useId();
  const errorId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const workspace = scope === 'workspace';

  return <section className="workspace-page-section workspace-card" aria-labelledby={heading}>
    <header>
      <div className="workspace-source-title">
        <h2 id={heading}>{onImportWebsite ? 'Add a source' : pdfAvailable ? 'Upload a source' : 'Upload a spreadsheet'}</h2>
        <SourceInfo label="Upload requirements" showOnHover>
          <ul className="workspace-source-help-list">
            <li><strong>CSV or Excel.</strong> Use a header row in each sheet. {workspace
              ? <>Up to {WORKSPACE_MAX_UPLOAD_BYTES / 1024} KB and {WORKSPACE_MAX_SOURCE_ROWS} data rows per file.</>
              : <>Up to {CATALOG_MAX_SPREADSHEET_REQUEST_BYTES / (1024 * 1024)} MB per upload request.</>}</li>
            {pdfAvailable && <li><strong>PDF.</strong> Up to {WORKSPACE_MAX_PDF_BYTES / (1024 * 1024)} MB and {WORKSPACE_MAX_PDF_PAGES} pages per file.
              {' '}Use a PDF that opens without a password.</li>}
            <li><strong>File names.</strong> Up to {SOURCE_FILENAME_MAX_LENGTH} characters.</li>
            {workspace && <li><strong>Workspace allowance.</strong> Add up to {WORKSPACE_MAX_SOURCES} files{onImportWebsite && ' or web pages'} in total.
              {pdfAvailable && <> You can process up to {WORKSPACE_PDF_PAGE_BUDGET} PDF pages.</>}</li>}
            <li><strong>Institution labels.</strong> Use an <strong>Institution</strong> column to label spreadsheet rows.</li>
            <li><strong>Data handling.</strong> {pdfAvailable && 'LlamaParse may process uploaded files. '}Gemini may receive relevant excerpts.</li>
          </ul>
        </SourceInfo>
      </div>
      <p>{description}</p>
    </header>
    <form className="workspace-source-upload" onSubmit={event => {
      event.preventDefault();
      if (disabled) return;
      onChooseFile();
      fileInput.current?.click();
    }} noValidate>
      <input ref={fileInput} type="file" accept={pdfAvailable ? '.csv,.xls,.xlsx,.pdf' : '.csv,.xls,.xlsx'} disabled={disabled} hidden
        onChange={async event => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          if (!file) return;
          try { await onUpload(file); }
          finally { input.value = ''; }
        }} />
      <div className="form-field">
        {uploadError && <p className="workspace-error" role="alert">{uploadError}</p>}
        <div className="workspace-actions">
          <PendingButton className="desk-primary source-upload-action" type="submit" disabled={disabled}
            pending={Boolean(pending)} pendingLabel={pending && uploadProgress[pending]}
            aria-invalid={Boolean(fileError) || undefined} aria-describedby={fileError ? errorId : undefined}>
            Upload file
          </PendingButton>
          {onImportWebsite && <button type="button" className="workspace-button" disabled={disabled} onClick={onImportWebsite}>
            Import website
          </button>}
        </div>
        {fileError && <p className="form-field-error" id={errorId} role="alert">{fileError}</p>}
      </div>
    </form>
  </section>;
}

type LibrarySource = SourcePreviewEntry & { inherited?: boolean; institutions?: string[]; removing?: boolean };

export function SourceLibrary<Source extends LibrarySource>({ sources, headingRef, description, summary, loading, error,
  writeDisabled, loadSheets, onPreview, onWebsiteRefresh, onRemove, includeSingleSheetName }: {
  sources: Source[];
  headingRef: Ref<HTMLHeadingElement>;
  description: string;
  summary?: string;
  loading?: boolean;
  error?: ReactNode;
  writeDisabled: boolean;
  loadSheets: SourceSheetLoader;
  onPreview: (source: Source) => void;
  onWebsiteRefresh?: (target: WebsiteRefreshTarget) => void;
  onRemove: (source: Source) => void;
  includeSingleSheetName?: boolean;
}) {
  const heading = useId();
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const visible = sources.filter(({ filename, institutions = [] }) =>
    [filename, ...institutions].some(name => name.toLowerCase().includes(query)));

  return <section className="workspace-page-section workspace-card" aria-labelledby={heading}>
    <header>
      <div className="workspace-heading-row">
        <h2 id={heading} ref={headingRef} tabIndex={-1}>Source library</h2>
        {summary && <span className="workspace-muted">{summary}</span>}
      </div>
      <p>{description}</p>
    </header>
    {error}
    {loading && <RouteLoading>Loading sources…</RouteLoading>}
    {!loading && !error && sources.length === 0 && <p>No sources yet. Upload a file to give the chatbot something to reference.</p>}
    {sources.length > 0 && <label className="desk-model-picker">Search sources
      <input type="search" value={search} placeholder={fieldExamples.sourceSearch} onChange={event => setSearch(event.target.value)} />
    </label>}
    {sources.length > 0 && !visible.length && <p>No sources match your search.</p>}
    {visible.length > 0 && <ul className="workspace-source-list">
      {visible.map(source => {
        const { filename, website, institutions = [] } = source;
        return <li key={source.id}>
          <div className="workspace-source-details">
            <div className="workspace-source-labels">
              <div className="workspace-source-title">
                <strong>{filename}</strong>
                <SampleSourceInfo filename={filename} />
              </div>
              {source.inherited && <span className="workspace-source-origin">Shared catalog</span>}
            </div>
            <p>
              {website ? <WebsiteSourceMetadata fetchedAt={website.fetchedAt} /> : source.pageCount
                ? `${source.pageCount} ${source.pageCount === 1 ? 'page' : 'pages'}`
                : `${source.rowCount} ${source.rowCount === 1 ? 'row' : 'rows'}`}
              {institutions.length === 1 && ` · ${institutions[0]}`}
              {institutions.length > 1 && ` · ${institutions.length} institutions`}
            </p>
          </div>
          <div className="workspace-actions workspace-source-actions">
            <button type="button" className="workspace-button" aria-label={`Preview ${filename}`} aria-haspopup="dialog"
              onClick={() => onPreview(source)}>Preview</button>
            {!website && !isWorkspacePdf(filename) && <SourceRowExport source={source} loadSheets={loadSheets}
              includeSingleSheetName={includeSingleSheetName} />}
            {website && onWebsiteRefresh && !source.inherited && !source.removing && <button type="button" className="workspace-button"
              disabled={writeDisabled} onClick={() => onWebsiteRefresh({ id: source.id, url: website.url })}>Check for updates</button>}
            {!source.inherited && <button type="button" className="workspace-button" disabled={writeDisabled}
              aria-label={`Remove ${filename}`} aria-haspopup="dialog" onClick={() => onRemove(source)}>Remove</button>}
          </div>
        </li>;
      })}
    </ul>}
  </section>;
}
