'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { TabList, TabPanel } from '@/app/components/Tabs';
import { WORKSPACE_MAX_SOURCES, WORKSPACE_MAX_SOURCE_ROWS, WORKSPACE_MAX_UPLOAD_BYTES, type WorkspaceSheet, type WorkspaceSource } from '@/lib/workspace/contracts';
import { workspaceApi } from './client-api';

function SourcePreview({ source, onClose }: { source: WorkspaceSource; onClose: () => void }) {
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
    workspaceApi<{ sheets: WorkspaceSheet[] }>(`/sources/${source.id}`, { signal: controller.signal })
      .then(({ sheets }) => setSheets(sheets))
      .catch(() => { if (!controller.signal.aborted) setError('Could not load the source rows.'); });
    return () => controller.abort();
  }, [source.id, attempt]);

  return (
    <dialog ref={dialog} className="workspace-dialog" onClose={onClose} aria-labelledby={headingId}>
      <header>
        <h2 id={headingId}>{source.filename}</h2>
        <button type="button" onClick={() => dialog.current?.close()} className="workspace-button">Close preview</button>
      </header>
      {error && <p className="workspace-error" role="alert">{error}{' '}
        <button type="button" className="workspace-button" onClick={() => setAttempt(attempt + 1)}>Retry</button>
      </p>}
      {!error && !sheets && <p role="status">Loading rows…</p>}
      {sheets && (sheets.length === 1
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
              {headings.map((_, col) => <td key={col}>{row[col]}</td>)}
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

export function WorkspaceSources({ sources, onUpdate }: { sources: WorkspaceSource[]; onUpdate: () => Promise<void> }) {
  const [preview, setPreview] = useState<WorkspaceSource | null>(null);
  const [remove, setRemove] = useState<WorkspaceSource | null>(null);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const actions = useRef<HTMLButtonElement>(null);

  async function upload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || pending) return;
    setPending(true);
    setStatus('Reading spreadsheet…');
    setError('');
    try {
      if (file.size > WORKSPACE_MAX_UPLOAD_BYTES) throw new Error('Choose a spreadsheet under 256 KB.');
      let csv;
      if (file.name.toLowerCase().endsWith('.csv')) {
        csv = await file.text();
      } else {
        const XLSX = await import('xlsx');
        const book = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
        csv = book.SheetNames.map((name) => `# Sheet: ${name}\n${XLSX.utils.sheet_to_csv(book.Sheets[name], { blankrows: false })}`).join('\n');
      }
      setStatus('Uploading source…');
      await workspaceApi('/sources', { method: 'POST', body: { filename: file.name, csv } });
      await onUpdate();
      setStatus(`${file.name} is ready to use.`);
    } catch (error) {
      await onUpdate();
      setStatus('');
      setError(error instanceof Error ? error.message : 'Could not upload the file.');
    } finally {
      setPending(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function removeSource(source: WorkspaceSource) {
    setPending(true);
    setStatus('');
    setError('');
    try {
      await workspaceApi(`/sources/${source.id}`, { method: 'DELETE' });
      await onUpdate();
      setStatus(`Removed ${source.filename}.`);
    } catch {
      await onUpdate();
      setError('Could not confirm removal. Check the source list before trying again.');
    } finally {
      setRemove(null);
      setPending(false);
      actions.current?.focus();
    }
  }

  return (
    <section className="workspace-card" aria-labelledby="workspace-sources-heading">
      <div className="workspace-heading-row">
        <h2 id="workspace-sources-heading">Sources</h2>
        <button ref={actions} type="button" className="desk-primary" disabled={pending || sources.length >= WORKSPACE_MAX_SOURCES}
          onClick={() => fileInput.current?.click()}>Upload source</button>
        <input ref={fileInput} type="file" accept=".csv,.xls,.xlsx" hidden onChange={upload} />
      </div>
      <p>Use CSV or Excel with a header on the first row. Each file can contain up to {WORKSPACE_MAX_SOURCE_ROWS} rows and must be under 256 KB. Uni Desk indexes uploaded rows for search and may send matching rows to Gemini. Use sample data and leave out personal details.</p>
      <p className="workspace-muted">{sources.length} of {WORKSPACE_MAX_SOURCES} sources</p>
      <p role="status">{status}</p>
      {error && <p className="workspace-error" role="alert">{error}</p>}
      {sources.length === 0 && <p>No sources yet. Upload a file to give the chatbot something to reference.</p>}
      <ul className="workspace-source-list">
        {sources.map((source) => (
          <li key={source.id}>
            <div><strong>{source.filename}</strong><p>{source.rowCount} {source.rowCount === 1 ? 'row' : 'rows'}</p></div>
            <div className="workspace-actions">
              <button type="button" className="workspace-button" aria-label={`Preview ${source.filename}`} onClick={() => setPreview(source)}>Preview</button>
              {remove?.id === source.id ? (
                <>
                  <button type="button" className="workspace-button" disabled={pending} onClick={() => setRemove(null)}>Cancel</button>
                  <button type="button" className="workspace-button workspace-danger" disabled={pending}
                    onClick={() => removeSource(source)}>Confirm removal</button>
                </>
              ) : (
                <button type="button" className="workspace-button" disabled={pending}
                  aria-label={`Remove ${source.filename}`} onClick={() => setRemove(source)}>Remove</button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {preview && <SourcePreview source={preview} onClose={() => setPreview(null)} />}
    </section>
  );
}
