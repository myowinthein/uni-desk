'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { DeskNavDisclosure } from '@/app/components/DeskNavDisclosure';
import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
import { FieldError } from '@/app/components/FieldError';
import { PendingButton } from '@/app/components/PendingButton';
import { ReferenceMarkdown } from '@/app/components/ReferenceMarkdown';
import { RouteLoading } from '@/app/components/RouteLoading';
import { SourceExportButton } from '@/app/components/SourceExportButton';
import { useToast } from '@/app/components/ToastProvider';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { TabList, TabPanel } from '@/app/components/Tabs';
import { WebsiteImporter, WebsiteSourceText } from '@/app/components/WebsiteImporter';
import { formatDate } from '@/lib/format';
import {
  WORKSPACE_MAX_PDF_BYTES, WORKSPACE_MAX_PDF_PAGES, WORKSPACE_PDF_PAGE_BUDGET, WORKSPACE_MAX_SOURCES,
  WORKSPACE_MAX_SOURCE_ROWS, WORKSPACE_MAX_UPLOAD_BYTES, isWorkspacePdf, type WorkspaceEvent, type WorkspaceSheet, type WorkspaceSource,
} from '@/lib/workspace/contracts';
import { COLLEGE_SCORECARD_SAMPLE_NAME } from '@/lib/workspace/college-scorecard';
import { DISCOVER_UNI_COURSE_COLUMN, DISCOVER_UNI_SAMPLE_NAME, isDiscoverUniCourseUrl } from '@/lib/workspace/discover-uni';
import { workspaceInstitutionError } from '@/lib/workspace/institutions';
import { readFileBase64 } from '@/lib/file-base64';
import { workspaceApi, workspaceUrl, type WorkspaceRequestScope } from './client-api';
import { WorkspacePage } from './workspace-page';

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

const scorecardPreviewHeadings = new Map([
  ['Graduation rate (% within 150% of expected time for first-time full-time undergraduates)', 'Graduation rate'],
  ['Median federal student loan debt among borrowers who completed (USD)', 'Median federal loan debt'],
  ['Median earnings 10 years after entry (USD for working former students who received federal aid and are no longer enrolled)', 'Median earnings after 10 years'],
]);

function SampleSourceInfo({ filename }: { filename: string }) {
  const note = sampleSourceNotes.get(filename);
  if (!note) return null;

  return <DeskNavDisclosure className="workspace-source-info" accessibleName={`About ${filename}`} showChevron={false} align="start"
    label={<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5m0-8h.01" />
    </svg>}>
    {() => note}
  </DeskNavDisclosure>;
}

function previewKey(source: WorkspaceSource) {
  return `${source.id}:${source.website?.fetchedAt ?? ''}`;
}

function SourcePreview({ source, scope, previews, onClose }: {
  source: WorkspaceSource; scope: WorkspaceRequestScope; previews: Map<string, WorkspaceSheet[]>; onClose: () => void;
}) {
  const { workspaceKey, workspaceId } = scope;
  const key = previewKey(source);
  const pdf = !source.website && isWorkspacePdf(source.filename);
  const [sheets, setSheets] = useState<WorkspaceSheet[] | null>(() => previews.get(key) ?? null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState(0);
  const headingId = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  useEffect(() => {
    if (previews.has(key)) return;
    const controller = new AbortController();
    setError('');
    workspaceApi<{ sheets: WorkspaceSheet[] }>(`/sources/${source.id}`, { workspaceKey, workspaceId, signal: controller.signal })
      .then(({ sheets }) => {
        if (controller.signal.aborted) return;
        if (previews.size >= 2) previews.delete(previews.keys().next().value!);
        previews.set(key, sheets);
        setSheets(sheets);
      })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load the source preview.'); });
    return () => controller.abort();
  }, [source.id, key, attempt, previews, workspaceId, workspaceKey]);

  return (
    <dialog ref={dialog} className="workspace-dialog" onClose={onClose} aria-labelledby={headingId}>
      <header className="source-preview-heading workspace-source-preview-heading">
        <h2 id={headingId} className="source-preview-title">{source.filename}</h2>
        {!pdf && !source.website && <div className="source-preview-actions">
          <SourceExportButton
            filename={source.filename}
            sheet={error ? undefined : sheets?.[tab]}
            includeSheetName={Boolean(sheets && sheets.length > 1)}
          />
        </div>}
        <button type="button" className="workspace-source-preview-close" aria-label="Close preview" title="Close preview"
          autoFocus onClick={() => dialog.current?.close()}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      </header>
      {error && <p className="workspace-error" role="alert">{error}{' '}
        <button type="button" className="workspace-button" onClick={() => setAttempt(attempt + 1)}>Retry</button>
      </p>}
      {!error && !sheets && <RouteLoading>Loading preview…</RouteLoading>}
      {source.website ? <>
        <p className="website-import-muted">
          <a className="website-import-url" href={source.website.url}>View official page <ExternalReferenceIcon /></a>
          Last fetched {formatDate(source.website.fetchedAt, { year: 'numeric', month: 'short', day: 'numeric' })}
        </p>
        {!error && sheets && <WebsiteSourceText sheets={sheets} />}
      </> : pdf && sheets?.[tab] ? (
        <>
          <div className="workspace-actions workspace-pagination" role="group" aria-label="PDF pages">
            <button type="button" className="workspace-button" disabled={tab === 0} onClick={() => setTab(tab - 1)}>Previous</button>
            <span role="status">Page {tab + 1} of {sheets.length}</span>
            <button type="button" className="workspace-button" disabled={tab + 1 === sheets.length} onClick={() => setTab(tab + 1)}>Next</button>
          </div>
          <div className="workspace-pdf-preview md-body" role="region" aria-label="Extracted PDF text" tabIndex={0}>
            {sheets[tab].rows.length
              ? <ReferenceMarkdown sourcePreview>{sheets[tab].rows.map(row => row[sheets[tab].headers.indexOf('Content')]).join('\n\n')}</ReferenceMarkdown>
              : <p>No text was extracted from this page.</p>}
          </div>
        </>
      ) : sheets && (sheets.length === 1
        ? <SheetRows sheet={sheets[0]} scorecard={source.filename === COLLEGE_SCORECARD_SAMPLE_NAME} />
        : <>
          <TabList id={headingId} label="Workbook sheets" labels={sheets.map(({ name }) => name)}
            selected={tab} onSelect={setTab} />
          {sheets.map((sheet, index) => (
            <TabPanel key={index} id={headingId} index={index} selected={tab} focusable={false}>
              {index === tab && <SheetRows sheet={sheet} scorecard={source.filename === COLLEGE_SCORECARD_SAMPLE_NAME} />}
            </TabPanel>
          ))}
        </>)}

    </dialog>
  );
}

function SheetColumnHeading({ column, label }: { column: string; label: string }) {
  const labelRef = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState(false);
  const shortened = column !== label;
  const hasDetails = shortened || clipped;

  useEffect(() => {
    const element = labelRef.current;
    if (!element || shortened) return;
    const measure = () => setClipped(element.scrollHeight > element.clientHeight + 1);
    const resize = new ResizeObserver(measure);
    measure();
    resize.observe(element);
    return () => resize.disconnect();
  }, [label, shortened, hasDetails]);

  const text = <span ref={labelRef} className="workspace-sheet-heading-label">{label}</span>;
  return <th scope="col" aria-label={column}>
    {hasDetails ? <DeskNavDisclosure className="workspace-sheet-heading-details" label={text}
      accessibleName={`Show full header for ${label}`} showChevron={false} align="start" contentKey={column}>
      {() => column}
    </DeskNavDisclosure> : text}
  </th>;
}

function SheetRows({ sheet, scorecard }: { sheet: WorkspaceSheet; scorecard: boolean }) {
  const [page, setPage] = useState(0);
  const limit = 25;
  const start = page * limit;
  const columns = Math.max(sheet.headers.length, ...sheet.rows.map((row) => row.length));
  const headings = Array.from({ length: columns }, (_, index) => sheet.headers[index] || `Column ${index + 1}`);
  return (
    <>
      <div className="workspace-table workspace-sheet-rows" role="region" aria-label="Source rows" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Sheet row</th>{headings.map((column, index) => (
            <SheetColumnHeading key={index} column={column} label={(scorecard && scorecardPreviewHeadings.get(column)) || column} />
          ))}</tr></thead>
          <tbody>{sheet.rows.slice(start, start + limit).map((row, index) => (
            <tr key={index}><th scope="row">{start + index + 2}</th>
              {headings.map((heading, col) => (
                <td key={col}>
                  {heading === DISCOVER_UNI_COURSE_COLUMN && isDiscoverUniCourseUrl(row[col] ?? '')
                    ? <a href={row[col]} target="_blank" rel="noopener noreferrer"
                        aria-label={`View course in row ${start + index + 2} on Discover Uni`}>View course <ExternalReferenceIcon /></a>
                    : row[col]}
                </td>
              ))}
            </tr>
          ))}</tbody>
        </table>
      </div>
      {sheet.rows.length > limit && (
        <div className="workspace-actions workspace-pagination">
          <button type="button" className="workspace-button" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Rows {start + 2}–{Math.min(start + limit, sheet.rows.length) + 1}</span>
          <button type="button" className="workspace-button" disabled={start + limit >= sheet.rows.length} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </>
  );
}

export function WorkspaceSources({ sources, onUpdate, onChange, previews, workspaceId, workspaceKey, assistToken, readOnly = false, pdfUploadsEnabled = false, websiteImportsEnabled = false }: {
  sources: WorkspaceSource[]; onUpdate: () => Promise<void>; onChange: (change: WorkspaceEvent) => void;
  previews: Map<string, WorkspaceSheet[]>; workspaceId?: string; workspaceKey?: string; assistToken?: string;
  readOnly?: boolean; pdfUploadsEnabled?: boolean; websiteImportsEnabled?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [institution, setInstitution] = useState('');
  const [useLlamaParse, setUseLlamaParse] = useState(false);
  const [updatingId, setUpdatingId] = useState<string>();
  const query = search.trim().toLowerCase();
  const visible = sources.filter(({ filename, institutions }) =>
    [filename, ...institutions].some((name) => name.toLowerCase().includes(query)));
  const [preview, setPreview] = useState<WorkspaceSource | null>(null);
  const [websiteImport, setWebsiteImport] = useState<{ id: string; url: string } | 'new'>();
  const [remove, setRemove] = useState<WorkspaceSource | null>(null);
  const [removeError, setRemoveError] = useState('');
  const [pending, setPending] = useState<'read' | 'upload' | 'pdf' | 'spreadsheet' | 'remove'>();
  const uploadCount = sources.filter(source => !source.inherited).length;
  const canUpload = !pending && !updatingId && uploadCount < WORKSPACE_MAX_SOURCES;
  const showToast = useToast();
  const [error, setError] = useState('');
  const [fileError, setFileError] = useState('');
  const fileErrorId = useId();
  const validation = useFieldValidation({ institution: workspaceInstitutionError(institution) });
  const fileInput = useRef<HTMLInputElement>(null);
  const sourceListHeading = useRef<HTMLHeadingElement>(null);

  const scope = { workspaceKey, workspaceId, assistToken };
  const previewSource = sources.find(source => source.id === preview?.id);

  useEffect(() => {
    const keys = new Set(sources.map(previewKey));
    for (const key of previews.keys()) if (!keys.has(key)) previews.delete(key);
    if (preview && !previewSource) setPreview(null);
  }, [preview, previewSource, previews, sources]);

  async function saveSource(file: File, csv: string, assignedInstitution?: string) {
    const source = await workspaceApi<WorkspaceSource>('/sources', {
      ...scope, method: 'POST', body: { filename: file.name, originalBytes: file.size, csv, institution: assignedInstitution },
    });
    onChange({ kind: 'sources', source });
    showToast(`${file.name} is ready to use.`);
  }

  function chooseFile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFileError('');
    if (canUpload && validation.validateForm(event.currentTarget)) fileInput.current?.click();
  }

  async function upload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !canUpload) return;
    const pdf = isWorkspacePdf(file.name);
    const llamaSpreadsheet = !pdf && pdfUploadsEnabled && useLlamaParse;
    const invalidFile = pdf && !pdfUploadsEnabled ? 'PDF uploads are unavailable. Choose a spreadsheet.'
      : pdf && file.size > WORKSPACE_MAX_PDF_BYTES ? 'Choose a PDF under 2 MB.'
        : !pdf && file.size > WORKSPACE_MAX_UPLOAD_BYTES ? 'Choose a spreadsheet under 256 KB.' : undefined;
    setFileError(invalidFile ?? '');
    if (invalidFile) {
      event.currentTarget.value = '';
      return;
    }
    setPending(pdf ? 'pdf' : llamaSpreadsheet ? 'spreadsheet' : 'read');
    setError('');
    try {
      if (pdf) {
        const encoded = await readFileBase64(file);
        const source = await workspaceApi<WorkspaceSource>('/sources/pdf', {
          ...scope, method: 'POST', body: { filename: file.name, file: encoded, institution },
        });
        onChange({ kind: 'sources', source });
        showToast(`${file.name} is ready to use.`);
      } else {
        if (llamaSpreadsheet) {
          const source = await workspaceApi<WorkspaceSource>('/sources', {
            ...scope, method: 'POST',
            body: { filename: file.name, file: await readFileBase64(file), parser: 'llamaparse', institution },
          });
          onChange({ kind: 'sources', source });
          showToast(`${file.name} is ready to use.`);
        } else {
          let csv;
          if (file.name.toLowerCase().endsWith('.csv')) {
            csv = await file.text();
          } else {
            const XLSX = await import('xlsx');
            const book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
            csv = book.SheetNames.map((name) => `# Sheet: ${name}\n${XLSX.utils.sheet_to_csv(book.Sheets[name], { blankrows: false })}`).join('\n');
          }
          setPending('upload');
          await saveSource(file, csv, institution);
        }
      }
      setInstitution('');
      validation.reset();
    } catch (error) {
      await onUpdate().catch(() => {});
      const message = error instanceof Error ? error.message : 'Could not upload the file.';
      setError(pdf ? `PDF import failed. ${message}` : message);
    } finally {
      setPending(undefined);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function toggleSource(source: WorkspaceSource) {
    if (readOnly || pending || updatingId) return;
    const enabled = source.enabled === false;
    setUpdatingId(source.id);
    setError('');
    try {
      await workspaceApi(`/sources/${source.id}`, { ...scope, method: 'PATCH', body: { enabled } });
      onChange({ kind: 'sources', sourceId: source.id, enabled });
      showToast(enabled ? 'Source enabled for AI answers.' : 'Source paused for AI answers.');
    } catch {
      setError('Could not confirm the source setting. Try again.');
      await onUpdate().catch(() => {});
    } finally {
      setUpdatingId(undefined);
    }
  }

  async function removeSource(source: WorkspaceSource) {
    if (readOnly || source.inherited || pending || updatingId) return;
    setPending('remove');
    setRemoveError('');
    try {
      await workspaceApi(`/sources/${source.id}`, { ...scope, method: 'DELETE' });
      onChange({ kind: 'sources', sourceId: source.id, removed: true });
      showToast(`Removed ${source.filename}.`);
      setRemove(null);
    } catch {
      await onUpdate().catch(() => {});
      setRemoveError('Could not confirm removal. Cancel to check the source list before trying again.');
    } finally {
      setPending(undefined);
    }
  }

  return (
    <WorkspacePage title="Sources" description="Enabled sources inform AI answers in this workspace’s student chats.">
      {error && <p className="workspace-error" role="alert">{error}</p>}
      {!readOnly && <>
        <section className="workspace-page-section workspace-card" aria-labelledby="add-source-heading">
          <header>
            <h2 id="add-source-heading">{pdfUploadsEnabled ? 'Upload a source' : 'Upload a spreadsheet'}</h2>
            <p>Use a CSV or Excel file under 256 KB with a header row and up to {WORKSPACE_MAX_SOURCE_ROWS} data rows. For several institutions, include an <strong>Institution</strong> column in each sheet and fill it in on every row.</p>
          </header>
          {pdfUploadsEnabled && <p>PDFs can be up to 2 MB and {WORKSPACE_MAX_PDF_PAGES} pages, with a {WORKSPACE_PDF_PAGE_BUDGET}-page limit per workspace. PDF files are sent to LlamaParse for text extraction.</p>}
          <p>Use sample data without personal details. Uni Desk can send matching excerpts to Gemini.</p>
          <form className="workspace-source-upload" onSubmit={chooseFile} noValidate>
            <div className="form-field">
              <label className="desk-model-picker">Institution for the entire file (optional)
                <input value={institution} disabled={Boolean(pending)} placeholder="e.g. University of Bath"
                  {...validation.fieldProps('institution', setInstitution)} />
              </label>
              <FieldError {...validation.fieldError('institution')} />
            </div>
            {pdfUploadsEnabled && <label className="source-import-option">
              <input type="checkbox" checked={useLlamaParse} disabled={!canUpload} onChange={event => setUseLlamaParse(event.target.checked)} />
              <span>Use LlamaParse for this CSV or Excel file <small>Useful for multiple tables on one sheet. Sends the file to LlamaParse.</small></span>
            </label>}
            <input ref={fileInput} type="file" accept={pdfUploadsEnabled ? '.csv,.xls,.xlsx,.pdf' : '.csv,.xls,.xlsx'} hidden onChange={upload} />
            <div className="form-field">
              <div className="workspace-actions">
                <PendingButton className="desk-primary source-upload-action" type="submit" disabled={!canUpload}
                  aria-invalid={Boolean(fileError) || undefined} aria-describedby={fileError ? fileErrorId : undefined}
                  pending={pending === 'read' || pending === 'upload' || pending === 'pdf' || pending === 'spreadsheet'}
                  pendingLabel={pending === 'pdf' ? 'Processing PDF…' : pending === 'spreadsheet' ? 'Processing spreadsheet…' : pending === 'read' ? 'Reading spreadsheet…' : 'Uploading…'}>
                  Upload file
                </PendingButton>
                {websiteImportsEnabled && <button type="button" className="workspace-button" disabled={Boolean(pending || updatingId)}
                  onClick={() => setWebsiteImport('new')}>Import website</button>}
              </div>
              {fileError && <p className="form-field-error" id={fileErrorId} role="alert">{fileError}</p>}
            </div>
          </form>
        </section>
      </>}
      <section className="workspace-page-section workspace-card" aria-labelledby="workspace-sources-heading">
        <div className="workspace-heading-row">
          <h2 id="workspace-sources-heading" ref={sourceListHeading} tabIndex={-1}>Source library</h2>
          <span className="workspace-muted">{uploadCount} of {WORKSPACE_MAX_SOURCES} upload slots used</span>
        </div>
        {sources.length === 0 && <p>No sources yet. Upload a file to give the chatbot something to reference.</p>}
        {sources.length > 0 && <label className="desk-model-picker">Search sources
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>}
        {sources.length > 0 && !visible.length && <p>No sources match your search.</p>}
        {visible.length > 0 && <ul className="workspace-source-list">
          {visible.map((source) => (
            <li key={source.id}>
              <div>
                <div className="workspace-source-title">
                  <strong>{source.filename}</strong>
                  <SampleSourceInfo filename={source.filename} />
                </div>
                <p>
                  {source.website ? 'Website' : source.pageCount
                    ? `Ready · ${source.pageCount} ${source.pageCount === 1 ? 'page' : 'pages'}`
                    : `${source.rowCount} ${source.rowCount === 1 ? 'row' : 'rows'}`}
                  {source.institutions.length === 1 && ` · ${source.institutions[0]}`}
                  {source.institutions.length > 1 && ` · ${source.institutions.length} institutions`}
                  {source.inherited && ' · Shared catalog'}
                  {readOnly && source.enabled === false && ' · Paused for AI'}
                </p>
              </div>
              <div className="workspace-actions">
                <button type="button" className="workspace-button" aria-label={`Preview ${source.filename}`} onClick={() => setPreview(source)}>Preview</button>
                {websiteImportsEnabled && !readOnly && source.website && !source.inherited && <button type="button" className="workspace-button"
                  disabled={Boolean(pending || updatingId)} onClick={() => source.website && setWebsiteImport({ id: source.id, url: source.website.url })}>Check for updates</button>}
                {!readOnly && (
                  <button className="workspace-source-switch" type="button" role="switch"
                    aria-label={`Use in chat (${source.filename})`} aria-checked={source.enabled !== false}
                    aria-disabled={Boolean(pending || updatingId) || undefined} aria-busy={updatingId === source.id || undefined}
                    onClick={() => toggleSource(source)}>
                    <span className="workspace-source-switch-track" aria-hidden="true">
                      <span className="workspace-source-switch-thumb">{updatingId === source.id && <SpinnerIcon />}</span>
                    </span>
                    Use in chat
                  </button>
                )}
                {!readOnly && !source.inherited && (
                  <button type="button" className="workspace-button" disabled={Boolean(pending || updatingId)}
                    aria-label={`Remove ${source.filename}`} aria-haspopup="dialog"
                    onClick={() => { setRemoveError(''); setRemove(source); }}>Remove</button>
                )}
              </div>
            </li>
          ))}
        </ul>}
      </section>
      {!readOnly && remove && <ConfirmationDialog title={`Remove ${remove.filename}?`}
        description="This deletes the workspace copy and removes it from AI answers."
        confirmLabel="Remove source" pendingLabel="Removing…" pending={pending === 'remove'}
        confirmDisabled={Boolean(removeError) || !sources.some(source => source.id === remove.id && !source.inherited)}
        error={removeError} fallbackFocus={sourceListHeading} onCancel={() => setRemove(null)} onConfirm={() => removeSource(remove)} />}
      {previewSource && <SourcePreview key={previewKey(previewSource)} scope={scope} previews={previews} source={previewSource} onClose={() => setPreview(null)} />}
      {!readOnly && websiteImport && <WebsiteImporter endpoint={workspaceUrl('/sources/website', workspaceId)} workspaceKey={workspaceKey} workspaceId={workspaceId} assistToken={assistToken}
        refresh={websiteImport === 'new' ? undefined : websiteImport} onClose={() => setWebsiteImport(undefined)}
        onSaved={async count => { await onUpdate(); showToast(count === 1 ? 'Website source saved.' : `${count} website sources saved.`); }} />}
    </WorkspacePage>
  );
}
