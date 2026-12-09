'use client';

import { useState, useEffect, useCallback, useId, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { fieldExamples } from '@/app/components/field-examples';
import { TabList, TabPanel } from '@/app/components/Tabs';
import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';
import { PendingButton } from '@/app/components/PendingButton';
import { PdfSourcePreview } from '@/app/components/PdfSourcePreview';
import { SourceExportButton } from '@/app/components/SourceExportButton';
import { useToast } from '@/app/components/ToastProvider';
import { readFileBase64 } from '@/lib/file-base64';
import { formatDate } from '@/lib/format';
import { xlsxToCSV } from '@/lib/xlsx-utils';
import type { SourceEntry } from '@/lib/types';
import { isWorkspacePdf, WORKSPACE_MAX_PDF_BYTES, WORKSPACE_MAX_PDF_PAGES, WORKSPACE_MAX_UPLOAD_BYTES } from '@/lib/workspace/contracts';
import { WebsiteImporter, type WebsiteRefreshTarget } from '@/app/components/WebsiteImporter';
import { WebsiteSourceHeading, WebsiteSourceMetadata, WebsiteSourceText } from '@/app/components/WebsiteSourcePreview';
import { adminReadAborted, useAdminData } from '../admin-data';

function formatRows(n: number) {
  return n.toLocaleString();
}

const PAGE_SIZE = 20;

type SheetData = { name: string; headers: string[]; rows: string[][] };

function SheetTable({ headers, rows }: { headers: string[]; rows: string[][] }) {
  const [page, setPage] = useState(0);
  const totalPages = Math.ceil(rows.length / PAGE_SIZE);
  const pageRows = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  return (
    <>
      <div className="source-preview-rows" role="region" aria-label="Source rows" tabIndex={0} style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <table style={{ width: '100%', minWidth: headers.length * 120, borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              {headers.map((h, i) => (
                <th key={i} scope="col" style={{ position: 'sticky', top: 0, background: 'var(--bg-surface)', zIndex: 1, padding: '9px 12px', textAlign: 'left', fontWeight: 600, fontSize: 12, color: 'var(--text-2)', borderBottom: '1px solid var(--border)', overflowWrap: 'anywhere' }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row, ri) => (
              <tr key={ri} style={{ borderTop: '1px solid var(--border)', background: ri % 2 === 0 ? 'var(--bg)' : 'var(--bg-hover)' }}>
                {headers.map((_, ci) => {
                  const cell = row[ci] ?? '';
                  return (
                    <td key={ci} style={{ padding: '8px 12px', color: 'var(--text-2)', overflowWrap: 'anywhere', verticalAlign: 'top' }}>
                      {cell}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {totalPages > 1 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 20px', borderTop: '1px solid var(--border)', flexShrink: 0, fontSize: 13 }}>
          <button onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0} style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid var(--border-md)', background: 'var(--bg)', cursor: page === 0 ? 'not-allowed' : 'pointer', color: page === 0 ? 'var(--text-4)' : 'var(--text-2)' }}>← Prev</button>
          <span style={{ color: 'var(--text-3)', flex: 1, textAlign: 'center' }}>
            Page {page + 1} of {totalPages} · rows {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, rows.length)} of {formatRows(rows.length)}
          </span>
          <button onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))} disabled={page === totalPages - 1} style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid var(--border-md)', background: 'var(--bg)', cursor: page === totalPages - 1 ? 'not-allowed' : 'pointer', color: page === totalPages - 1 ? 'var(--text-4)' : 'var(--text-2)' }}>Next →</button>
        </div>
      )}
    </>
  );
}

function SourcePreview({ src }: { src: SourceEntry }) {
  const admin = useAdminData();
  const key = `sources-preview:${src.id}`;
  const [sheets, setSheets] = useState<SheetData[]>(() => admin.get<SheetData[]>(key) ?? []);
  const [activeSheet, setActiveSheet] = useState(0);
  const [loading, setLoading] = useState(() => !admin.get(key));
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const tabId = useId();

  useEffect(() => {
    let disposed = false;
    setLoading(!admin.get(key));
    setError('');
    setActiveSheet(0);
    void admin.read<SheetData[]>(key, attempt ? 0 : 120_000, async signal => {
      const response = await admin.request(`/api/sources/${src.id}/rows`, { signal });
      if (!response.ok) throw new Error('Could not load source rows');
      const data = await response.json();
      return data.type === 'multi-sheet' ? data.sheets : [{ name: '', headers: data.headers, rows: data.rows }];
    }).then(result => {
      if (!disposed) setSheets(result);
    }).catch((failure) => {
      if (!disposed && !adminReadAborted(failure)) setError('Could not load source rows.');
    }).finally(() => {
      if (!disposed) setLoading(false);
    });
    return () => { disposed = true; };
  }, [admin, key, src.id, attempt]);

  const current = sheets[activeSheet];
  const totalRows = sheets.reduce((sum, sheet) => sum + sheet.rows.length, 0);
  const table = current?.rows.length
    ? <SheetTable key={activeSheet} headers={current.headers} rows={current.rows} />
    : <p style={{ padding: 24, color: 'var(--text-3)' }}>No rows found.</p>;

  return (
    <section className={src.website ? 'source-detail website-source-preview' : 'source-detail'} aria-labelledby={`${tabId}-title`}>
      <header className="source-preview-heading">
        {src.website ? <WebsiteSourceHeading id={`${tabId}-title`} title={src.filename} url={src.website.url} />
          : <div className="source-preview-title">
            <h2 id={`${tabId}-title`}>{src.filename}</h2>
            {!loading && !error && (
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                {src.pageCount ? `${src.pageCount} ${src.pageCount === 1 ? 'page' : 'pages'}`
                  : `${formatRows(totalRows)} rows total · ${sheets.length} ${sheets.length === 1 ? 'sheet' : 'sheets'}`}
              </div>
            )}
          </div>}
        {!src.website && !src.pageCount && <div className="source-preview-actions">
          <SourceExportButton filename={src.filename} sheet={loading || error ? undefined : current} />
        </div>}
      </header>

      {loading ? (
        <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 24, color: 'var(--text-3)', fontSize: 14 }}>
          <SpinnerIcon />
          Loading preview…
        </div>
      ) : error ? (
        <div className="admin-action-error" role="alert">
          {error}{' '}
          <button type="button" className="staff-button" onClick={() => setAttempt((count) => count + 1)}>Retry</button>
        </div>
      ) : src.website ? <WebsiteSourceText sheets={sheets} /> : src.pageCount
        ? <PdfSourcePreview sheets={sheets} buttonClassName="staff-button" />
        : sheets.length > 1 ? (
        <>
          <TabList
            id={tabId}
            label="Workbook sheets"
            labels={sheets.map((sheet) => `${sheet.name} (${formatRows(sheet.rows.length)})`)}
            selected={activeSheet}
            onSelect={setActiveSheet}
          />
          {sheets.map((sheet, index) => (
            <TabPanel key={index} id={tabId} index={index} selected={activeSheet} focusable={sheet.rows.length === 0}>
              {index === activeSheet ? table : null}
            </TabPanel>
          ))}
        </>
      ) : table}
    </section>
  );
}

type Catalog = { sources: SourceEntry[]; llama: boolean; websites: boolean };

export default function SourcesPage() {
  const showToast = useToast();
  const router = useRouter();
  const admin = useAdminData();
  const [cachedCatalog] = useState(() => admin.get<Catalog>('sources'));
  const [llamaAvailable, setLlamaAvailable] = useState(cachedCatalog?.llama ?? false);
  const [websiteAvailable, setWebsiteAvailable] = useState(cachedCatalog?.websites ?? false);
  const [websiteImport, setWebsiteImport] = useState<WebsiteRefreshTarget | 'new'>();
  const [updatingId, setUpdatingId] = useState<string>();
  const [search, setSearch] = useState('');
  const [sources, setSources] = useState<SourceEntry[]>(cachedCatalog?.sources ?? []);
  const [isLoadingSources, setIsLoadingSources] = useState(!cachedCatalog);
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'converting' | 'uploading' | 'parsing' | 'pdf'>('idle');
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState('');
  const [fileError, setFileError] = useState('');
  const fileErrorId = useId();
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removalTarget, setRemovalTarget] = useState<SourceEntry | null>(null);
  const [removeError, setRemoveError] = useState('');
  const [viewSource, setViewSource] = useState<SourceEntry | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const active = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const filteredSources = sources.filter(({ filename }) => filename.toLowerCase().includes(search.trim().toLowerCase()));
  const selectedSource = sources.find(source => source.id === viewSource?.id) ?? sources[0];
  const isBusy = isLoadingSources || uploadStatus !== 'idle' || removingId !== null || Boolean(updatingId);

  const loadSources = useCallback(async (force = false) => {
    setIsLoadingSources(!admin.get('sources'));
    setLoadError(false);
    try {
      const catalog = await admin.read<Catalog>('sources', force ? 0 : 60_000, async signal => {
        const response = await admin.request('/api/sources', { signal });
        if (!response.ok) throw new Error('Source list request failed');
        const sources = await response.json() as SourceEntry[];
        if (!Array.isArray(sources)) throw new Error('Invalid source list');
        return {
          sources,
          llama: response.headers.get('X-Uni-Desk-Spreadsheet-Parser') === 'available',
          websites: response.headers.get('X-Uni-Desk-Website-Importer') === 'available',
        };
      });
      if (active.current) {
        const latest = admin.get<Catalog>('sources') ?? catalog;
        setSources(latest.sources);
        setLlamaAvailable(latest.llama);
        setWebsiteAvailable(latest.websites);
      }
      return catalog.sources;
    } catch (failure) {
      if (active.current && !adminReadAborted(failure)) setLoadError(true);
    } finally {
      if (active.current) setIsLoadingSources(false);
    }
  }, [admin]);

  useEffect(() => {
    active.current = true;
    void loadSources();
    const visible = () => { if (!document.hidden) void loadSources(); };
    document.addEventListener('visibilitychange', visible);
    return () => {
      active.current = false;
      document.removeEventListener('visibilitychange', visible);
    };
  }, [loadSources]);

  function updateCatalog(update: (current: SourceEntry[]) => SourceEntry[]) {
    const saved = admin.get<Catalog>('sources');
    const next = update(saved?.sources ?? sources);
    admin.set('sources', { sources: next, llama: llamaAvailable, websites: websiteAvailable });
    if (active.current) setSources(next);
  }

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || isBusy) return;
    setActionError('');
    setFileError('');

    const pdf = isWorkspacePdf(file.name);
    const invalidFile = sources.some((source) => source.filename === file.name)
      ? `"${file.name}" is already in your sources. Remove it first or rename the file.`
      : pdf && !llamaAvailable ? 'PDF uploads are unavailable. Choose a spreadsheet.'
        : pdf && file.size > WORKSPACE_MAX_PDF_BYTES ? 'Choose a PDF under 2 MB.' : undefined;
    if (invalidFile) {
      setFileError(invalidFile);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    let uploading = false;
    const submit = (path: string, body: { file: string } | { csv: string }) => {
      uploading = true;
      return admin.request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, filename: file.name, response: 'changes' }),
      });
    };

    try {
      let response: Response | undefined;
      if (pdf || (llamaAvailable && file.size <= WORKSPACE_MAX_UPLOAD_BYTES)) {
        setUploadStatus(pdf ? 'pdf' : 'parsing');
        const encoded = await readFileBase64(file);
        response = await submit(pdf ? '/api/sources/pdf' : '/api/sources', { file: encoded });
        if (!pdf && !response.ok && (await response.clone().json().catch(() => null))?.spreadsheetFallback === true) {
          response = undefined;
          uploading = false;
        }
      }
      if (!response) {
        setUploadStatus('converting');
        let csv: string;
        if (file.name.toLowerCase().endsWith('.csv')) {
          csv = await file.text();
        } else {
          const XLSX = await import('xlsx');
          const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
          csv = xlsxToCSV(XLSX, workbook);
        }
        setUploadStatus('uploading');
        response = await submit('/api/sources', { csv });
      }
      if (response.status === 401) { router.replace('/admin/login'); return; }
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        const message = error?.error ?? 'Could not upload the source. Try again.';
        if (response.status === 400 || response.status === 413) setFileError(message);
        else setActionError(message);
        return;
      }
      const saved = await response.json() as SourceEntry;
      updateCatalog(current => [...current.filter(source => source.id !== saved.id), saved]);
      showToast(`${file.name} uploaded.`);
    } catch {
      if (uploading) {
        const latest = await loadSources(true);
        if (latest?.some((source) => source.filename === file.name)) {
          showToast(`${file.name} uploaded.`);
        } else {
          setActionError(`Could not confirm the upload of ${file.name}. Check the source list before trying again.`);
        }
      } else {
        setFileError(`Could not read ${file.name}. Check the file and try again.`);
      }
    } finally {
      setUploadStatus('idle');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  async function toggleSource(source: SourceEntry) {
    const enabled = source.enabled === false;
    setUpdatingId(source.id);
    setActionError('');
    try {
      const response = await admin.request(`/api/sources/${source.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled, response: 'changes' }),
      });
      if (response.status === 401) { router.replace('/admin/login'); return; }
      if (!response.ok) throw new Error('Could not update source');
      const changed = await response.json() as { id: string; enabled: boolean };
      updateCatalog(current => current.map(entry => entry.id === changed.id ? { ...entry, enabled: changed.enabled } : entry));
      showToast(enabled ? 'Source enabled for AI answers.' : 'Source paused for AI answers.');
    } catch {
      setActionError('Could not confirm the source setting. Try again.');
      await loadSources(true);
    } finally {
      setUpdatingId(undefined);
    }
  }

  const handleRemove = async (source: SourceEntry) => {
    if (isBusy || loadError) return;
    const { id, filename } = source;
    setRemovingId(id);
    setRemoveError('');
    try {
      const resp = await admin.request(`/api/sources/${id}?response=changes`, { method: 'DELETE' });
      if (resp.status === 401) { router.replace('/admin/login'); return; }
      if (!resp.ok) throw new Error('Could not confirm removal');
      admin.invalidate(`sources-preview:${id}`, true);
      updateCatalog(current => current.filter(entry => entry.id !== id));
      showToast(`Removed ${filename}.`);
      setRemovalTarget(null);
    } catch {
      const latest = await loadSources(true);
      setRemoveError(latest && !latest.some(entry => entry.id === id)
        ? 'The source is no longer listed. Uni Desk couldn’t confirm removal of its indexed rows.'
        : 'Could not confirm removal. Cancel to check the source list before trying again.');
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <>
      <main className="staff-page staff-sources">
        <header className="staff-page-heading">
          <div>
            <h1 ref={headingRef} tabIndex={-1}>Sources</h1>
            <p>Enabled sources feed guest chat and are copied into new demo workspaces.</p>
          </div>
          <div className="form-field">
            <div className="source-preview-actions">
              <PendingButton
                disabled={isBusy || loadError}
                pending={uploadStatus !== 'idle'}
                pendingLabel={uploadStatus === 'pdf' ? 'Processing PDF…' : uploadStatus === 'converting' ? 'Reading spreadsheet…'
                  : uploadStatus === 'parsing' ? 'Processing spreadsheet…' : 'Uploading…'}
                aria-invalid={Boolean(fileError) || undefined} aria-describedby={fileError ? fileErrorId : undefined}
                onClick={() => { setFileError(''); fileInputRef.current?.click(); }}
                className="desk-primary source-upload-action"
              >
                Upload file
              </PendingButton>
              {websiteAvailable && <button type="button" className="staff-button" onClick={() => setWebsiteImport('new')} disabled={isBusy || loadError}>Import website</button>}
            </div>
            {fileError && <p className="form-field-error" id={fileErrorId} role="alert">{fileError}</p>}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept={llamaAvailable ? '.csv,.xlsx,.xls,.pdf' : '.csv,.xlsx,.xls'}
            onChange={handleFileSelected}
            disabled={isBusy || loadError}
            hidden
          />
        </header>
        <div className="sources-workbench">
          <section className="sources-browser" aria-label="Source files">
            {llamaAvailable && <p className="staff-inline-status">Uni Desk sends files to LlamaParse for extraction when available. PDFs can be up to 2 MB and {WORKSPACE_MAX_PDF_PAGES} pages.</p>}
            {actionError && <p className="admin-action-error" role="alert">{actionError}</p>}

            {loadError && (
              <div className="staff-inbox-state" role="alert">
                <p>Could not load the source list.</p>
                <button type="button" className="staff-button" onClick={() => void loadSources(true)}>Retry</button>
              </div>
            )}
            {isLoadingSources ? (
              <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '24px 0', color: 'var(--text-4)', fontSize: 14 }}>
                <SpinnerIcon />
                Loading sources…
              </div>
            ) : sources.length > 0 ? (
              <>
                <p className="staff-inline-status">{sources.length} {sources.length === 1 ? 'source' : 'sources'} uploaded</p>
                <label className="desk-model-picker">Search sources
                  <input type="search" value={search} placeholder={fieldExamples.sourceSearch} onChange={(event) => setSearch(event.target.value)} />
                </label>
                {!filteredSources.length && <p>No sources match your search.</p>}
                {filteredSources.length > 0 && <div className="sources-list">
                  <div className="source-list-row source-list-header">
                    <div>Source</div><div>Added</div><div>Entries</div><div />
                  </div>
                  {filteredSources.map((src) => (
                    <div
                      key={src.id}
                      className="source-list-row"
                      data-active={selectedSource?.id === src.id}
                    >
                      <button type="button" className="source-list-filename source-file-select"
                        aria-pressed={selectedSource?.id === src.id} onClick={() => setViewSource(src)}>{src.filename}</button>
                      {src.website ? <div className="source-list-meta"><WebsiteSourceMetadata fetchedAt={src.website.fetchedAt} /></div> : <>
                        <div className="source-list-meta"><span>Upload date</span>{formatDate(src.uploadedAt, { year: 'numeric', month: 'short', day: 'numeric' })}</div>
                        <div className="source-list-meta"><span>Entries</span>{src.pageCount
                          ? `${src.pageCount} ${src.pageCount === 1 ? 'page' : 'pages'}` : formatRows(src.rowCount)}</div>
                      </>}
                      <div className="source-list-actions">
                        <button type="button" onClick={() => setViewSource(src)} className="staff-button"
                          aria-label={`Preview ${src.filename}`}>Preview</button>
                        {websiteAvailable && src.website && !src.removing && <button type="button" className="staff-button" disabled={isBusy}
                          onClick={() => src.website && setWebsiteImport({ id: src.id, url: src.website.url })}>Check for updates</button>}
                        <PendingButton className="staff-button" disabled={isBusy || loadError || src.removing}
                          aria-label={`Use ${src.filename} in AI answers`} aria-pressed={src.enabled !== false}
                          pending={updatingId === src.id} pendingLabel="Saving…" onClick={() => toggleSource(src)}>
                          {src.enabled === false ? 'AI off' : 'AI on'}
                        </PendingButton>
                        <button type="button" onClick={() => { setRemoveError(''); setRemovalTarget(src); }}
                          disabled={isBusy || loadError} className="staff-button staff-danger" aria-haspopup="dialog"
                          aria-label={`Remove ${src.filename}`}>Remove</button>
                      </div>
                    </div>
                  ))}
                </div>}
              </>
            ) : !loadError && (
              <p className="staff-inbox-state">No sources yet. Add admissions information for the AI to reference.</p>
            )}
          </section>
        {selectedSource ? <SourcePreview key={selectedSource.id} src={selectedSource} />
          : <section className="source-detail source-detail-empty"><p>Select a source to preview its contents.</p></section>}
        </div>
      </main>
      {removalTarget && <ConfirmationDialog title={`Remove ${removalTarget.filename}?`}
        description="This deletes the source from the public catalog. Existing workspaces keep their copies."
        confirmLabel="Remove source" pendingLabel="Removing…" pending={removingId !== null}
        confirmDisabled={isBusy || loadError || Boolean(removeError) || !sources.some(source => source.id === removalTarget.id)}
        error={removeError} fallbackFocus={headingRef} onCancel={() => setRemovalTarget(null)} onConfirm={() => handleRemove(removalTarget)} />}
      {websiteImport && <WebsiteImporter<SourceEntry> endpoint="/api/sources/website" refresh={websiteImport === 'new' ? undefined : websiteImport}
        onClose={() => setWebsiteImport(undefined)} onSaved={async (count, saved, action) => {
          if (saved.length) updateCatalog(current => {
            const next = [...current];
            for (const source of saved) {
              const index = next.findIndex(item => item.id === source.id || (source.website && item.website?.url === source.website.url));
              if (index === -1) next.push(source);
              else next[index] = source;
            }
            return next;
          });
          if (saved.length < count) await loadSources(true);
          if (action !== 'checked') showToast(count === 1 ? 'Website source saved.' : `${count} website sources saved.`);
        }} />}
    </>
  );
}
