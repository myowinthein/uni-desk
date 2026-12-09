'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { FieldError } from '@/app/components/FieldError';
import { fieldExamples } from '@/app/components/field-examples';
import { SourceLibrary, SourceUploadCard, type SourceUploadPhase } from '@/app/components/SourceLibrary';
import { SourcePreview, sourcePreviewKey, type SourceSheetLoader } from '@/app/components/SourcePreview';
import { useToast } from '@/app/components/ToastProvider';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { WebsiteImporter, type WebsiteRefreshTarget } from '@/app/components/WebsiteImporter';
import {
  WORKSPACE_MAX_PDF_BYTES, WORKSPACE_MAX_PDF_PAGES, WORKSPACE_PDF_PAGE_BUDGET, WORKSPACE_MAX_SOURCES,
  WORKSPACE_MAX_SOURCE_ROWS, WORKSPACE_MAX_UPLOAD_BYTES, isWorkspacePdf, type WorkspaceEvent, type WorkspaceSheet, type WorkspaceSource,
} from '@/lib/workspace/contracts';
import { workspaceInstitutionError } from '@/lib/workspace/institutions';
import { readFileBase64 } from '@/lib/file-base64';
import { workspaceApi, workspaceUrl, WorkspaceRequestError } from './client-api';
import { WorkspacePage } from './workspace-page';

export function WorkspaceSources({ sources, onUpdate, onChange, previews, workspaceId, workspaceKey, assistToken, readOnly = false, pdfUploadsEnabled = false, websiteImportsEnabled = false }: {
  sources: WorkspaceSource[]; onUpdate: () => Promise<void>; onChange: (change: WorkspaceEvent) => void;
  previews: Map<string, WorkspaceSheet[]>; workspaceId?: string; workspaceKey?: string; assistToken?: string;
  readOnly?: boolean; pdfUploadsEnabled?: boolean; websiteImportsEnabled?: boolean;
}) {
  const [institution, setInstitution] = useState('');
  const [preview, setPreview] = useState<WorkspaceSource | null>(null);
  const [websiteImport, setWebsiteImport] = useState<WebsiteRefreshTarget | 'new'>();
  const [remove, setRemove] = useState<WorkspaceSource | null>(null);
  const [removeError, setRemoveError] = useState('');
  const [pending, setPending] = useState<SourceUploadPhase | 'remove'>();
  const uploadCount = sources.filter(source => !source.inherited).length;
  const canAddSource = !readOnly && !pending && uploadCount < WORKSPACE_MAX_SOURCES;
  const showToast = useToast();
  const [error, setError] = useState('');
  const [fileError, setFileError] = useState('');
  const validation = useFieldValidation({ institution: workspaceInstitutionError(institution) });
  const sourceListHeading = useRef<HTMLHeadingElement>(null);

  const scope = { workspaceKey, workspaceId, assistToken };
  const previewSource = sources.find(source => source.id === preview?.id);
  const loadSheets: SourceSheetLoader = useCallback(async (sourceId, key, signal, refresh) => {
    const cached = previews.get(key);
    if (cached && !refresh) return cached;

    const { sheets } = await workspaceApi<{ sheets: WorkspaceSheet[] }>(`/sources/${sourceId}`, { workspaceKey, workspaceId, assistToken, signal });
    if (!signal.aborted) {
      const oldest = previews.keys().next().value;
      if (!previews.has(key) && previews.size >= 2 && oldest) previews.delete(oldest);
      previews.set(key, sheets);
    }
    return sheets;
  }, [assistToken, previews, workspaceId, workspaceKey]);

  useEffect(() => {
    if (readOnly) {
      setRemove(null);
      setWebsiteImport(undefined);
    }
  }, [readOnly]);

  useEffect(() => {
    const keys = new Set(sources.map(sourcePreviewKey));
    for (const key of previews.keys()) if (!keys.has(key)) previews.delete(key);
    if (preview && !previewSource) setPreview(null);
  }, [preview, previewSource, previews, sources]);

  async function upload(file: File) {
    if (!canAddSource) return;
    const pdf = isWorkspacePdf(file.name);
    const llamaSpreadsheet = !pdf && pdfUploadsEnabled;
    const invalidFile = pdf && !pdfUploadsEnabled ? 'PDF uploads are unavailable. Choose a spreadsheet.'
      : pdf && file.size > WORKSPACE_MAX_PDF_BYTES ? 'Choose a PDF under 2 MB.'
        : !pdf && file.size > WORKSPACE_MAX_UPLOAD_BYTES ? 'Choose a spreadsheet under 256 KB.' : undefined;
    setFileError(invalidFile ?? '');
    if (invalidFile) return;
    setPending(pdf ? 'pdf' : llamaSpreadsheet ? 'spreadsheet' : 'read');
    setError('');
    try {
      let source: WorkspaceSource | undefined;
      if (pdf) {
        source = await workspaceApi<WorkspaceSource>('/sources/pdf', {
          ...scope, method: 'POST', body: { filename: file.name, file: await readFileBase64(file), institution },
        });
      } else if (llamaSpreadsheet) {
        try {
          source = await workspaceApi<WorkspaceSource>('/sources', {
            ...scope, method: 'POST',
            body: { filename: file.name, file: await readFileBase64(file), institution },
          });
        } catch (failure) {
          if (!(failure instanceof WorkspaceRequestError && failure.spreadsheetFallback)) throw failure;
        }
      }
      if (!source && !pdf) {
        setPending('read');
        let csv;
        if (file.name.toLowerCase().endsWith('.csv')) {
          csv = await file.text();
        } else {
          const XLSX = await import('xlsx');
          const book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
          csv = book.SheetNames.map((name) => `# Sheet: ${name}\n${XLSX.utils.sheet_to_csv(book.Sheets[name], { blankrows: false })}`).join('\n');
        }
        setPending('upload');
        source = await workspaceApi<WorkspaceSource>('/sources', {
          ...scope, method: 'POST', body: { filename: file.name, originalBytes: file.size, csv, institution },
        });
      }
      if (!source) throw new Error('Could not confirm the upload. Check the source list before trying again.');
      onChange({ kind: 'sources', source });
      showToast(`${file.name} is ready to use.`);
      setInstitution('');
      validation.reset();
    } catch (error) {
      await onUpdate().catch(() => {});
      const message = error instanceof Error ? error.message : 'Could not upload the file.';
      setError(pdf ? `PDF import failed. ${message}` : message);
    } finally {
      setPending(undefined);
    }
  }

  async function removeSource(source: WorkspaceSource) {
    if (readOnly || source.inherited || pending) return;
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
    <WorkspacePage title="Sources">
      {error && <p className="workspace-error" role="alert">{error}</p>}
      <SourceUploadCard description="Add sample files the AI can use to answer student questions."
        pdfAvailable={pdfUploadsEnabled} disabled={!canAddSource} pending={pending === 'remove' ? undefined : pending}
        fileError={fileError} beforeChoose={form => { setFileError(''); return validation.validateForm(form); }}
        onUpload={upload} onImportWebsite={websiteImportsEnabled ? () => setWebsiteImport('new') : undefined}
        requirements={<>
          <li><strong>CSV or Excel.</strong> Up to 256 KB and {WORKSPACE_MAX_SOURCE_ROWS} data rows, with a header row in each sheet.</li>
          {pdfUploadsEnabled && <li><strong>PDF.</strong> Up to 2 MB and {WORKSPACE_MAX_PDF_PAGES} pages per file, with a {WORKSPACE_PDF_PAGE_BUDGET}-page allowance per workspace. Use a PDF that opens without a password.</li>}
          <li><strong>Workspace.</strong> Up to {WORKSPACE_MAX_SOURCES} file or website uploads. File names can be up to 160 characters.</li>
          <li><strong>Institution labels.</strong> Optional. Use the field below for one institution. To label several, add an <strong>Institution</strong> column to each sheet and fill it in on every data row.</li>
          <li><strong>Data handling.</strong> {pdfUploadsEnabled && 'LlamaParse may process uploaded files. '}Gemini may receive relevant excerpts.</li>
        </>}
        fields={<div className="form-field">
          <label className="desk-model-picker">Institution for the entire file (optional)
            <input value={institution} disabled={readOnly || Boolean(pending)} placeholder={fieldExamples.institution}
              {...validation.fieldProps('institution', setInstitution)} />
          </label>
          <FieldError {...validation.fieldError('institution')} />
        </div>} />
      <SourceLibrary sources={sources} headingRef={sourceListHeading}
        description="The chatbot can use all sources in this library to answer student questions."
        summary={`${uploadCount} of ${WORKSPACE_MAX_SOURCES} upload slots used`}
        writeDisabled={readOnly || Boolean(pending)} loadSheets={loadSheets} onPreview={setPreview}
        onWebsiteRefresh={websiteImportsEnabled ? setWebsiteImport : undefined}
        onRemove={source => { setRemoveError(''); setRemove(source); }} />
      {!readOnly && remove && <ConfirmationDialog title={`Remove ${remove.filename}?`}
        description="This permanently deletes the workspace copy. Future AI answers will stop using this source."
        confirmLabel="Remove source" pendingLabel="Removing…" pending={pending === 'remove'}
        confirmDisabled={Boolean(removeError) || !sources.some(source => source.id === remove.id && !source.inherited)}
        error={removeError} fallbackFocus={sourceListHeading} onCancel={() => setRemove(null)} onConfirm={() => removeSource(remove)} />}
      {previewSource && <SourcePreview key={sourcePreviewKey(previewSource)} source={previewSource}
        initialSheets={previews.get(sourcePreviewKey(previewSource))} loadSheets={loadSheets} onClose={() => setPreview(null)} />}
      {!readOnly && websiteImport && <WebsiteImporter<WorkspaceSource> endpoint={workspaceUrl('/sources/website', workspaceId)} workspaceKey={workspaceKey} workspaceId={workspaceId} assistToken={assistToken}
        refresh={websiteImport === 'new' ? undefined : websiteImport} onClose={() => setWebsiteImport(undefined)}
        onSaved={async (count, saved, action) => {
          for (const source of saved) onChange({ kind: 'sources', source });
          if (saved.length < count) await onUpdate().catch(() => {});
          if (action !== 'checked') showToast(count === 1 ? 'Website source saved.' : `${count} website sources saved.`);
        }} />}
    </WorkspacePage>
  );
}
