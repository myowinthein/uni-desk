'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ExternalReferenceIcon } from '@/app/components/ExternalReferenceIcon';
import { PendingButton } from '@/app/components/PendingButton';
import { ReferenceMarkdown } from '@/app/components/ReferenceMarkdown';
import { useToast } from '@/app/components/ToastProvider';
import { TabList, TabPanel } from '@/app/components/Tabs';
import {
  WORKSPACE_MAX_PDF_BYTES, WORKSPACE_MAX_PDF_PAGES, WORKSPACE_PDF_PAGE_BUDGET, WORKSPACE_MAX_SOURCES,
  WORKSPACE_MAX_SOURCE_ROWS, WORKSPACE_MAX_UPLOAD_BYTES, isWorkspacePdf, type WorkspaceSheet, type WorkspaceSource,
} from '@/lib/workspace/contracts';
import { COLLEGE_SCORECARD_QUESTION, COLLEGE_SCORECARD_SAMPLE_NAME, COLLEGE_SCORECARD_SAMPLE_PATH } from '@/lib/workspace/college-scorecard';
import { DISCOVER_UNI_COURSE_COLUMN, DISCOVER_UNI_SAMPLE_NAME, isDiscoverUniCourseUrl } from '@/lib/workspace/discover-uni';
import { WORKSPACE_MAX_INSTITUTION_LENGTH } from '@/lib/workspace/institutions';
import { downloadCsv } from '@/lib/csv-export';
import { workspaceApi } from './client-api';
import { WorkspacePage } from './workspace-page';

function SourcePreview({ source, workspaceId, onClose }: { source: WorkspaceSource; workspaceId?: string; onClose: () => void }) {
  const pdf = isWorkspacePdf(source.filename);
  const [sheets, setSheets] = useState<WorkspaceSheet[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState(0);
  const headingId = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    workspaceApi<{ sheets: WorkspaceSheet[] }>(`/sources/${source.id}`, { workspaceId, signal: controller.signal })
      .then(({ sheets }) => setSheets(sheets))
      .catch(() => { if (!controller.signal.aborted) setError('Could not load the source preview.'); });
    return () => controller.abort();
  }, [source.id, attempt, workspaceId]);

  return (
    <dialog ref={dialog} className="workspace-dialog" onClose={onClose} aria-labelledby={headingId}>
      <header>
        <h2 id={headingId}>{source.filename}</h2>
        <button type="button" onClick={() => dialog.current?.close()} className="workspace-button">Close preview</button>
      </header>
      {error && <p className="workspace-error" role="alert">{error}{' '}
        <button type="button" className="workspace-button" onClick={() => setAttempt(attempt + 1)}>Retry</button>
      </p>}
      {!error && !sheets && <p role="status">Loading preview…</p>}
      {!pdf && sheets?.[tab] && <button type="button" className="workspace-button" onClick={() => {
        const sheet = sheets[tab];
        downloadCsv(`${source.filename.replace(/\.[^.]+$/, '')}${sheets.length > 1 ? ` - ${sheet.name}` : ''}.csv`, [sheet.headers, ...sheet.rows]);
      }}>Export CSV</button>}
      {pdf && sheets?.[tab] ? (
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
        ? <SheetRows sheet={sheets[0]} />
        : <>
          <TabList id={headingId} label="Workbook sheets" labels={sheets.map(({ name }) => name)}
            selected={tab} onSelect={setTab} />
          {sheets.map((sheet, index) => (
            <TabPanel key={index} id={headingId} index={index} selected={tab} focusable={false}>
              {index === tab && <SheetRows sheet={sheet} />}
            </TabPanel>
          ))}
        </>)}

    </dialog>
  );
}

function SheetRows({ sheet }: { sheet: WorkspaceSheet }) {
  const [page, setPage] = useState(0);
  const limit = 25;
  const start = page * limit;
  const columns = Math.max(sheet.headers.length, ...sheet.rows.map((row) => row.length));
  const headings = Array.from({ length: columns }, (_, index) => sheet.headers[index] || `Column ${index + 1}`);
  return (
    <>
      <div className="workspace-table" role="region" aria-label="Source rows" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Row</th>{headings.map((column, index) => <th key={index} scope="col">{column}</th>)}</tr></thead>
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

export function WorkspaceSources({ sources, onUpdate, workspaceId, assistToken, readOnly = false, pdfUploadsEnabled = false }: {
  sources: WorkspaceSource[]; onUpdate: () => Promise<void>; workspaceId?: string; assistToken?: string;
  readOnly?: boolean; pdfUploadsEnabled?: boolean;
}) {
  const [search, setSearch] = useState('');
  const [institution, setInstitution] = useState('');
  const query = search.trim().toLowerCase();
  const visible = sources.filter(({ filename, institutions }) =>
    [filename, ...institutions].some((name) => name.toLowerCase().includes(query)));
  const discoverUniAdded = sources.some(({ filename }) => filename === DISCOVER_UNI_SAMPLE_NAME);
  const scorecardAdded = sources.some(({ filename }) => filename === COLLEGE_SCORECARD_SAMPLE_NAME);
  const [preview, setPreview] = useState<WorkspaceSource | null>(null);
  const [remove, setRemove] = useState<WorkspaceSource | null>(null);
  const [pending, setPending] = useState<'read' | 'upload' | 'pdf' | 'sample' | 'remove'>();
  const canUpload = !pending && sources.length < WORKSPACE_MAX_SOURCES;
  const showToast = useToast();
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const actions = useRef<HTMLButtonElement>(null);

  async function saveSource(filename: string, csv: string, assignedInstitution?: string) {
    await workspaceApi('/sources', {
      workspaceId, assistToken, method: 'POST', body: { filename, csv, institution: assignedInstitution },
    });
    await onUpdate();
    showToast(`${filename} is ready to use.`);
  }

  async function upload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !canUpload) return;
    const pdf = isWorkspacePdf(file.name);
    setPending(pdf ? 'pdf' : 'read');
    setError('');
    try {
      if (pdf) {
        if (!pdfUploadsEnabled) throw new Error('PDF uploads are unavailable. You can upload a spreadsheet.');
        if (file.size > WORKSPACE_MAX_PDF_BYTES) throw new Error('Choose a PDF under 2 MB.');
        const encoded = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => typeof reader.result === 'string'
            ? resolve(reader.result.slice(reader.result.indexOf(',') + 1))
            : reject(new Error('Could not read the PDF.'));
          reader.onerror = () => reject(new Error('Could not read the PDF.'));
          reader.readAsDataURL(file);
        });
        await workspaceApi('/sources/pdf', {
          workspaceId, assistToken, method: 'POST', body: { filename: file.name, file: encoded, institution },
        });
        await onUpdate();
        showToast(`${file.name} is ready to use.`);
      } else {
        if (file.size > WORKSPACE_MAX_UPLOAD_BYTES) throw new Error('Choose a spreadsheet under 256 KB.');
        let csv;
        if (file.name.toLowerCase().endsWith('.csv')) {
          csv = await file.text();
        } else {
          const XLSX = await import('xlsx');
          const book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
          csv = book.SheetNames.map((name) => `# Sheet: ${name}\n${XLSX.utils.sheet_to_csv(book.Sheets[name], { blankrows: false })}`).join('\n');
        }
        setPending('upload');
        await saveSource(file.name, csv, institution);
      }
      setInstitution('');
    } catch (error) {
      await onUpdate();
      const message = error instanceof Error ? error.message : 'Could not upload the file.';
      setError(pdf ? `PDF import failed. ${message}` : message);
    } finally {
      setPending(undefined);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function addScorecard() {
    if (!canUpload || scorecardAdded) return;
    setPending('sample');
    setError('');
    try {
      const response = await fetch(COLLEGE_SCORECARD_SAMPLE_PATH);
      if (!response.ok) throw new Error('Could not load the College Scorecard sample.');
      await saveSource(COLLEGE_SCORECARD_SAMPLE_NAME, await response.text());
    } catch (error) {
      await onUpdate();
      setError(error instanceof Error ? error.message : 'Could not add the College Scorecard sample.');
    } finally {
      setPending(undefined);
    }
  }

  async function removeSource(source: WorkspaceSource) {
    setPending('remove');
    setError('');
    try {
      await workspaceApi(`/sources/${source.id}`, { workspaceId, assistToken, method: 'DELETE' });
      await onUpdate();
      showToast(`Removed ${source.filename}.`);
    } catch {
      await onUpdate();
      setError('Could not confirm removal. Check the source list before trying again.');
    } finally {
      setRemove(null);
      setPending(undefined);
      actions.current?.focus();
    }
  }

  return (
    <WorkspacePage title="Sources" description="Manage the course information Uni Desk uses to answer student questions.">
      {error && <p className="workspace-error" role="alert">{error}</p>}
      {!readOnly && <>
        <section className="workspace-page-section workspace-card" aria-labelledby="add-source-heading">
          <h2 id="add-source-heading">{pdfUploadsEnabled ? 'Upload a source' : 'Upload a spreadsheet'}</h2>
          <p>Use a CSV or Excel file under 256 KB with a header row and up to {WORKSPACE_MAX_SOURCE_ROWS} data rows. For several institutions, include an <strong>Institution</strong> column in each sheet and fill it in on every row.</p>
          {pdfUploadsEnabled && <p>PDFs can be up to 2 MB and {WORKSPACE_MAX_PDF_PAGES} pages, with a {WORKSPACE_PDF_PAGE_BUDGET}-page limit per workspace. PDF files are sent to LlamaParse for text extraction.</p>}
          <p>Use sample data without personal details. Uni Desk can send matching excerpts to Gemini.</p>
          <label className="desk-model-picker">Institution for the entire file (optional)
            <input value={institution} maxLength={WORKSPACE_MAX_INSTITUTION_LENGTH} disabled={Boolean(pending)}
              placeholder="e.g. University of Bath" onChange={(event) => setInstitution(event.target.value)} />
          </label>
          <input ref={fileInput} type="file" accept={pdfUploadsEnabled ? '.csv,.xls,.xlsx,.pdf' : '.csv,.xls,.xlsx'} hidden onChange={upload} />
          <div className="workspace-actions">
            <PendingButton ref={actions} className="desk-primary" disabled={!canUpload}
              pending={pending === 'read' || pending === 'upload' || pending === 'pdf'}
              pendingLabel={pending === 'pdf' ? 'Processing PDF…' : pending === 'read' ? 'Reading spreadsheet…' : 'Uploading…'}
              onClick={() => fileInput.current?.click()}>Choose file to upload</PendingButton>
          </div>
        </section>
      </>}
      {(!readOnly || scorecardAdded) && (
        <section className="workspace-page-section workspace-card" aria-labelledby="sample-source-heading">
          <div className="workspace-heading-row">
            <h2 id="sample-source-heading">U.S. College Scorecard sample</h2>
            {scorecardAdded ? <span className="workspace-muted">Added</span> : (
              <PendingButton className="workspace-button" disabled={!canUpload}
                pending={pending === 'sample'} pendingLabel="Adding…" onClick={addScorecard}>Add College Scorecard</PendingButton>
            )}
          </div>
          <p>Compare tuition, graduation rates, federal student loan debt, and earnings across 15 U.S. colleges.</p>
          {scorecardAdded && !readOnly && <p>In Student View, try “{COLLEGE_SCORECARD_QUESTION}”</p>}
          <p className="workspace-muted">
            Selected from the <a href="https://collegescorecard.ed.gov/data/">U.S. Department of Education’s 2 November 2026 College Scorecard release</a>. Figures represent different reporting periods and populations.
          </p>
        </section>
      )}
      <section className="workspace-page-section workspace-card" aria-labelledby="workspace-sources-heading">
        <div className="workspace-heading-row">
          <h2 id="workspace-sources-heading">Uploaded sources</h2>
          <span className="workspace-muted">{sources.length} of {WORKSPACE_MAX_SOURCES} sources</span>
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
                <strong>{source.filename}</strong>
                <p>
                  {source.pageCount
                    ? `Ready · ${source.pageCount} ${source.pageCount === 1 ? 'page' : 'pages'}`
                    : `${source.rowCount} ${source.rowCount === 1 ? 'row' : 'rows'}`}
                  {source.institutions.length === 1 && ` · ${source.institutions[0]}`}
                  {source.institutions.length > 1 && ` · ${source.institutions.length} institutions`}
                </p>
              </div>
              <div className="workspace-actions">
                <button type="button" className="workspace-button" aria-label={`Preview ${source.filename}`} onClick={() => setPreview(source)}>Preview</button>
                {!readOnly && (remove?.id === source.id ? (
                  <>
                    <button type="button" className="workspace-button" disabled={Boolean(pending)} onClick={() => setRemove(null)}>Cancel</button>
                    <PendingButton className="workspace-button workspace-danger" disabled={Boolean(pending)}
                      pending={pending === 'remove'} pendingLabel="Removing…" onClick={() => removeSource(source)}>Confirm removal</PendingButton>
                  </>
                ) : (
                  <button type="button" className="workspace-button" disabled={Boolean(pending)}
                    aria-label={`Remove ${source.filename}`} onClick={() => setRemove(source)}>Remove</button>
                ))}
              </div>
            </li>
          ))}
        </ul>}
        {discoverUniAdded && <p className="workspace-muted">
          Discover Uni contains 36 courses selected and reformatted on 2 December 2026 from the <a href="https://www.hesa.ac.uk/data-and-analysis/discover-uni-dataset">HESA Discover Uni dataset</a> under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Follow the course links for current fees and entry requirements.
        </p>}
      </section>
      {preview && <SourcePreview workspaceId={workspaceId} source={preview} onClose={() => setPreview(null)} />}
    </WorkspacePage>
  );
}
