'use client';

import { useId, useRef, useState, type ReactNode, type Ref } from 'react';
import { DeskNavDisclosure } from './DeskNavDisclosure';
import { ExternalReferenceIcon } from './ExternalReferenceIcon';
import { fieldExamples } from './field-examples';
import { PendingButton } from './PendingButton';
import { RouteLoading } from './RouteLoading';
import { SourceRowExport, type SourcePreviewEntry, type SourceSheetLoader } from './SourcePreview';
import type { WebsiteRefreshTarget } from './WebsiteImporter';
import { WebsiteSourceMetadata } from './WebsiteSourcePreview';
import { isWorkspacePdf } from '@/lib/workspace/contracts';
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

function SourceInfo({ label, showOnHover, children }: { label: string; showOnHover?: boolean; children: ReactNode }) {
  return <DeskNavDisclosure className="workspace-source-info" accessibleName={label} showChevron={false} align="start" showOnHover={showOnHover}
    label={<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5m0-8h.01" />
    </svg>}>
    {() => children}
  </DeskNavDisclosure>;
}

const uploadProgress = {
  pdf: 'Processing PDF…',
  spreadsheet: 'Processing spreadsheet…',
  read: 'Reading spreadsheet…',
  upload: 'Uploading…',
};

export type SourceUploadPhase = keyof typeof uploadProgress;

export function SourceUploadCard({ description, requirements, fields, pdfAvailable, disabled, pending, fileError, uploadError,
  beforeChoose, onUpload, onImportWebsite }: {
  description: string;
  requirements: ReactNode;
  fields?: ReactNode;
  pdfAvailable: boolean;
  disabled: boolean;
  pending?: SourceUploadPhase;
  fileError: string;
  uploadError?: string;
  beforeChoose: (form: HTMLFormElement) => boolean;
  onUpload: (file: File) => Promise<void>;
  onImportWebsite?: () => void;
}) {
  const heading = useId();
  const errorId = useId();
  const fileInput = useRef<HTMLInputElement>(null);

  return <section className="workspace-page-section workspace-card" aria-labelledby={heading}>
    <header>
      <div className="workspace-source-title">
        <h2 id={heading}>{pdfAvailable ? 'Upload a source' : 'Upload a spreadsheet'}</h2>
        <SourceInfo label="Upload requirements" showOnHover>
          <ul className="workspace-upload-requirements">{requirements}</ul>
        </SourceInfo>
      </div>
      <p>{description}</p>
    </header>
    <form className="workspace-source-upload" onSubmit={event => {
      event.preventDefault();
      if (!disabled && beforeChoose(event.currentTarget)) fileInput.current?.click();
    }} noValidate>
      {fields}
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
                ? `Ready · ${source.pageCount} ${source.pageCount === 1 ? 'page' : 'pages'}`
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
