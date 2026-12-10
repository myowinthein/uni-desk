'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { PendingButton } from '@/app/components/PendingButton';
import { SourceLibrary, SourceUploadCard, type SourceUploadPhase } from '@/app/components/SourceLibrary';
import { SourcePreview, sourcePreviewKey, type SourceSheetLoader } from '@/app/components/SourcePreview';
import { useToast } from '@/app/components/ToastProvider';
import { WebsiteImporter, type WebsiteRefreshTarget } from '@/app/components/WebsiteImporter';
import { WorkspaceRetryFeedback } from '@/app/workspace/workspace-feedback';
import { WorkspacePage } from '@/app/workspace/workspace-page';
import { readFileBase64 } from '@/lib/file-base64';
import { formatDate } from '@/lib/format';
import { readSpreadsheetAsCsv } from '@/lib/xlsx-utils';
import type { SourceEntry } from '@/lib/types';
import {
  isWorkspacePdf, WORKSPACE_MAX_PDF_BYTES, WORKSPACE_MAX_PDF_PAGES, WORKSPACE_MAX_UPLOAD_BYTES, type WorkspaceSheet,
} from '@/lib/workspace/contracts';
import { adminReadAborted, useAdminData } from '../admin-data';

type Catalog = { sources: SourceEntry[]; llama: boolean; websites: boolean };
type SourceRows = { type: 'multi-sheet'; sheets: WorkspaceSheet[] } | {
  type: 'flat'; headers: string[]; rows: string[][];
};

export default function SourcesPage() {
  const showToast = useToast();
  const router = useRouter();
  const admin = useAdminData();
  const [cachedCatalog] = useState(() => admin.get<Catalog>('sources'));
  const [llamaAvailable, setLlamaAvailable] = useState(cachedCatalog?.llama ?? false);
  const [websiteAvailable, setWebsiteAvailable] = useState(cachedCatalog?.websites ?? false);
  const [websiteImport, setWebsiteImport] = useState<WebsiteRefreshTarget | 'new'>();
  const [updatingId, setUpdatingId] = useState<string>();
  const [sources, setSources] = useState<SourceEntry[]>(cachedCatalog?.sources ?? []);
  const [isLoadingSources, setIsLoadingSources] = useState(!cachedCatalog);
  const [retryingSources, setRetryingSources] = useState(false);
  const [uploadPhase, setUploadPhase] = useState<SourceUploadPhase>();
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState('');
  const [toggleError, setToggleError] = useState('');
  const [fileError, setFileError] = useState('');
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removalTarget, setRemovalTarget] = useState<SourceEntry | null>(null);
  const [removeError, setRemoveError] = useState('');
  const [retryRemoval, setRetryRemoval] = useState(false);
  const [previewId, setPreviewId] = useState<string>();

  const active = useRef(false);
  const sourceListHeading = useRef<HTMLHeadingElement>(null);
  const previewSource = sources.find(source => source.id === previewId);
  const isBusy = isLoadingSources || Boolean(uploadPhase) || removingId !== null || Boolean(updatingId);

  const loadSheets: SourceSheetLoader = useCallback((id, key, _signal, refresh) =>
    admin.read<WorkspaceSheet[]>(`sources-preview:${key}`, refresh ? 0 : 120_000, async signal => {
      const response = await admin.request(`/api/sources/${id}/rows`, { signal });
      if (!response.ok) throw new Error('Could not load source rows.');
      const data: SourceRows = await response.json();
      return data.type === 'multi-sheet' ? data.sheets : [{ name: '', headers: data.headers, rows: data.rows }];
    }), [admin]);

  const loadSources = useCallback(async (force = false) => {
    setIsLoadingSources(!admin.get('sources'));
    try {
      const catalog = await admin.read<Catalog>('sources', 60_000, async signal => {
        const response = await admin.request('/api/sources', { signal });
        if (!response.ok) throw new Error('Source list request failed');
        const sources = await response.json() as SourceEntry[];
        if (!Array.isArray(sources)) throw new Error('Invalid source list');
        return {
          sources,
          llama: response.headers.get('X-Uni-Desk-Spreadsheet-Parser') === 'available',
          websites: response.headers.get('X-Uni-Desk-Website-Importer') === 'available',
        };
      }, { refresh: force });
      if (active.current) {
        const latest = admin.get<Catalog>('sources') ?? catalog;
        setSources(latest.sources);
        setLlamaAvailable(latest.llama);
        setWebsiteAvailable(latest.websites);
        setLoadError(false);
      }
      return catalog.sources;
    } catch (failure) {
      if (active.current && !adminReadAborted(failure)) setLoadError(true);
    } finally {
      if (active.current) setIsLoadingSources(false);
    }
  }, [admin]);

  async function retrySources() {
    setRetryingSources(true);
    try { await loadSources(true); }
    finally { if (active.current) setRetryingSources(false); }
  }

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

  async function upload(file: File) {
    if (isBusy || loadError) return;
    setActionError('');
    setFileError('');

    const pdf = isWorkspacePdf(file.name);
    const invalidFile = sources.some((source) => source.filename === file.name)
      ? `"${file.name}" is already in your sources. Remove it first or rename the file.`
      : pdf && !llamaAvailable ? 'PDF uploads are unavailable. Choose a spreadsheet.'
        : pdf && file.size > WORKSPACE_MAX_PDF_BYTES ? 'Choose a PDF that is 2 MB or smaller.' : undefined;
    if (invalidFile) {
      setFileError(invalidFile);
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
        setUploadPhase(pdf ? 'pdf' : 'spreadsheet');
        const encoded = await readFileBase64(file);
        response = await submit(pdf ? '/api/sources/pdf' : '/api/sources', { file: encoded });
        if (!pdf && !response.ok && (await response.clone().json().catch(() => null))?.spreadsheetFallback === true) {
          response = undefined;
          uploading = false;
        }
      }
      if (!response) {
        setUploadPhase('read');
        const csv = await readSpreadsheetAsCsv(file, { detectHeaders: true });
        setUploadPhase('upload');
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
          setActionError('Couldn’t confirm the upload. Check the source list.');
        }
      } else {
        setFileError(`Could not read ${file.name}. Check the file and try again.`);
      }
    } finally {
      setUploadPhase(undefined);
    }
  }

  async function toggleSource(source: SourceEntry) {
    if (isBusy || loadError || source.removing) return;
    const enabled = source.enabled === false;
    setUpdatingId(source.id);
    setToggleError('');
    try {
      const response = await admin.request(`/api/sources/${source.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled, response: 'changes' }),
      });
      if (response.status === 401) { router.replace('/admin/login'); return; }
      if (!response.ok) throw new Error('Could not update source');
      const changed = await response.json() as { id: string; enabled: boolean };
      updateCatalog(current => current.map(entry => entry.id === changed.id ? { ...entry, enabled: changed.enabled } : entry));
      showToast(changed.enabled ? 'Source enabled for new workspaces.' : 'Source paused for new workspaces.');
    } catch {
      setToggleError('Could not confirm the source setting. Try again.');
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
    setRetryRemoval(false);
    try {
      const resp = await admin.request(`/api/sources/${id}?response=changes`, { method: 'DELETE' });
      if (resp.status === 401) { router.replace('/admin/login'); return; }
      if (!resp.ok) {
        if ((await resp.json().catch(() => null))?.code === 'VECTOR_REMOVAL_UNCONFIRMED') {
          const latest = await loadSources(true);
          if (latest?.some(entry => entry.id === id && entry.removing)) {
            setRemoveError('Couldn’t confirm removal of the indexed rows. Try again.');
            setRetryRemoval(true);
            return;
          }
        }
        throw new Error('Could not confirm removal');
      }
      admin.invalidate(`sources-preview:${id}:`, true);
      updateCatalog(current => current.filter(entry => entry.id !== id));
      showToast(`Removed ${filename}.`);
      setRemovalTarget(null);
    } catch {
      const latest = await loadSources(true);
      setRemoveError(latest && !latest.some(entry => entry.id === id)
        ? 'Source removed from the list. Indexed rows may remain.'
        : 'Couldn’t confirm removal. Check the source list.');
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <WorkspacePage title="Sources">
      <SourceUploadCard description={websiteAvailable ? 'Add files or import web pages for the shared catalog.' : 'Add files to the shared catalog.'}
        pdfAvailable={llamaAvailable} disabled={isBusy || loadError} pending={uploadPhase} fileError={fileError} uploadError={actionError}
        beforeChoose={() => { setFileError(''); return true; }} onUpload={upload}
        onImportWebsite={websiteAvailable ? () => setWebsiteImport('new') : undefined}
        requirements={<>
          <li><strong>CSV or Excel.</strong> Use a header row in each sheet.</li>
          {llamaAvailable && <li><strong>PDF.</strong> Up to 2 MB and {WORKSPACE_MAX_PDF_PAGES} pages per file. Use a PDF that opens without a password.</li>}
          <li><strong>File names.</strong> Up to 160 characters.</li>
          <li><strong>Data handling.</strong> {llamaAvailable && 'LlamaParse may process uploaded files. '}Gemini may receive relevant excerpts.</li>
        </>} />
      <SourceLibrary sources={sources} headingRef={sourceListHeading}
        description="Catalog changes affect new workspaces. Existing workspaces keep their own copies."
        summary={isLoadingSources || loadError ? undefined : `${sources.length} ${sources.length === 1 ? 'source' : 'sources'}`}
        loading={isLoadingSources && !loadError} writeDisabled={isBusy || loadError} loadSheets={loadSheets} includeSingleSheetName
        error={loadError && <WorkspaceRetryFeedback message={admin.get<Catalog>('sources')
          ? 'Couldn’t refresh the catalog. Showing the last loaded sources.' : 'Could not load the source list.'}
          retrying={retryingSources} disabled={isLoadingSources} onRetry={retrySources} />}
        onPreview={source => { setToggleError(''); setPreviewId(source.id); }}
        onWebsiteRefresh={websiteAvailable ? setWebsiteImport : undefined}
        onRemove={source => { setRemoveError(''); setRemovalTarget(source); }} />
      {previewSource && <SourcePreview key={sourcePreviewKey(previewSource)} source={previewSource} loadSheets={loadSheets}
        initialSheets={admin.get<WorkspaceSheet[]>(`sources-preview:${sourcePreviewKey(previewSource)}`)}
        onClose={() => setPreviewId(undefined)} details={<div className="source-catalog-details">
          <div className="workspace-actions">
            {!previewSource.website && <time dateTime={previewSource.uploadedAt}>
              Added {formatDate(previewSource.uploadedAt, { year: 'numeric', month: 'short', day: 'numeric' })}
            </time>}
            <PendingButton className="workspace-button" disabled={isBusy || loadError || previewSource.removing}
              aria-label="Include in new workspaces" aria-pressed={previewSource.enabled !== false}
              pending={updatingId === previewSource.id} pendingLabel="Saving…" onClick={() => toggleSource(previewSource)}>
              <span>Include in new workspaces <span aria-hidden="true">({previewSource.enabled === false ? 'off' : 'on'})</span></span>
            </PendingButton>
          </div>
          {toggleError && <p className="workspace-error" role="alert">{toggleError}</p>}
        </div>} />}
      {removalTarget && <ConfirmationDialog title={`Remove ${removalTarget.filename}?`}
        description="This deletes the source from the shared catalog. Existing workspaces keep their copies."
        confirmLabel="Remove source" pendingLabel="Removing…" pending={removingId !== null}
        confirmDisabled={isBusy || loadError || (Boolean(removeError) && !retryRemoval) || !sources.some(source => source.id === removalTarget.id)}
        error={removeError} fallbackFocus={sourceListHeading} onCancel={() => setRemovalTarget(null)} onConfirm={() => handleRemove(removalTarget)} />}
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
    </WorkspacePage>
  );
}
