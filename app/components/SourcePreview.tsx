'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { DeskNavDisclosure } from './DeskNavDisclosure';
import { ExternalReferenceIcon } from './ExternalReferenceIcon';
import { PendingButton } from './PendingButton';
import { PdfSourcePreview } from './PdfSourcePreview';
import { RouteLoading } from './RouteLoading';
import { SourceDialogClose } from './SourceDialogClose';
import { TabList, TabPanel } from './Tabs';
import { useToast } from './ToastProvider';
import { WebsiteSourceText, WebsiteSourceTitle } from './WebsiteSourcePreview';
import { downloadSheetCsv } from '@/lib/csv-export';
import { isWorkspacePdf, type WorkspaceSheet, type WorkspaceSource } from '@/lib/workspace/contracts';
import { DISCOVER_UNI_COURSE_COLUMN, isDiscoverUniCourseUrl } from '@/lib/workspace/discover-uni';
import { WorkspaceRetryFeedback } from '@/app/workspace/workspace-feedback';

export type SourcePreviewEntry = Pick<WorkspaceSource, 'id' | 'filename' | 'rowCount' | 'pageCount' | 'website'>;
export type SourceSheetLoader = (id: string, key: string, signal: AbortSignal, refresh?: boolean) => Promise<WorkspaceSheet[]>;

export function sourcePreviewKey(source: SourcePreviewEntry) {
  return `${source.id}:${source.website?.digest ?? source.website?.fetchedAt ?? ''}`;
}

export function SourceRowExport({ source, loadSheets, includeSingleSheetName = false }: {
  source: SourcePreviewEntry;
  loadSheets: SourceSheetLoader;
  includeSingleSheetName?: boolean;
}) {
  const [loading, setLoading] = useState(false);
  const [choices, setChoices] = useState<WorkspaceSheet[]>();
  const request = useRef<AbortController>();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const showToast = useToast();

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (choices && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [choices]);

  function exportSheets(sheets: WorkspaceSheet[]) {
    const available = sheets.filter(sheet => sheet.rows.length > 0);
    if (available.length > 1) setChoices(available);
    else if (available.length) downloadSheetCsv(source.filename, available[0], includeSingleSheetName || sheets.length > 1);
    else showToast('This source has no rows to export.', 'error');
  }

  async function exportSource() {
    if (request.current) return;
    try {
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      const sheets = await loadSheets(source.id, sourcePreviewKey(source), controller.signal);
      if (!controller.signal.aborted) exportSheets(sheets);
    } catch {
      if (!request.current?.signal.aborted) showToast('Could not export this source. Try again.', 'error');
    } finally {
      if (request.current && !request.current.signal.aborted) setLoading(false);
      request.current = undefined;
    }
  }

  return <>
    <PendingButton ref={trigger} className="workspace-button" aria-label={`Export CSV for ${source.filename}`}
      disabled={!source.rowCount} pending={loading} pendingLabel="Preparing CSV…" onClick={exportSource}>
      Export CSV
    </PendingButton>
    {choices && <dialog ref={dialog} className="workspace-dialog workspace-source-export-dialog" aria-labelledby={titleId}
      onClose={() => { setChoices(undefined); trigger.current?.focus(); }}>
      <h2 id={titleId}>Export {source.filename}</h2>
      <form className="workspace-form" onSubmit={event => {
        event.preventDefault();
        const sheet = choices[Number(new FormData(event.currentTarget).get('sheet'))];
        if (!sheet) return;
        downloadSheetCsv(source.filename, sheet, true);
        dialog.current?.close();
      }}>
        <label className="desk-model-picker">Sheet
          <select name="sheet" autoFocus>
            {choices.map((sheet, index) => <option key={index} value={index}>{sheet.name || `Sheet ${index + 1}`}</option>)}
          </select>
        </label>
        <div className="workspace-actions">
          <button type="button" className="workspace-button" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="desk-primary">Export CSV</button>
        </div>
      </form>
    </dialog>}
  </>;
}

export function SourcePreview({ source, initialSheets, loadSheets, details, onClose }: {
  source: SourcePreviewEntry;
  initialSheets?: WorkspaceSheet[];
  loadSheets: SourceSheetLoader;
  details?: ReactNode;
  onClose: () => void;
}) {
  const key = sourcePreviewKey(source);
  const pdf = !source.website && isWorkspacePdf(source.filename);
  const textPreview = Boolean(source.website) || pdf;
  const [sheets, setSheets] = useState(initialSheets);
  const [error, setError] = useState('');
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState(0);
  const headingId = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    loadSheets(source.id, key, controller.signal, attempt > 0)
      .then(sheets => {
        if (controller.signal.aborted) return;
        setSheets(sheets);
        setError('');
      })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load the source preview.'); })
      .finally(() => { if (!controller.signal.aborted) setRetrying(false); });
    return () => controller.abort();
  }, [source.id, key, attempt, loadSheets]);

  return (
    <dialog ref={dialog} className={`workspace-dialog source-preview${textPreview ? ' source-preview-with-divider' : ''}`}
      onClose={onClose} aria-labelledby={headingId}>
      <header className="source-preview-heading source-dialog-heading">
        <h2 id={headingId} className="source-preview-title" aria-label={source.website ? source.filename.trim() : undefined}>
          {source.website ? <WebsiteSourceTitle title={source.filename} url={source.website.url} /> : source.filename}
        </h2>
        <SourceDialogClose label="Close preview" autoFocus onClick={() => dialog.current?.close()} />
      </header>
      <div className="source-preview-body">
        {details}
        {error && <WorkspaceRetryFeedback message={error} retrying={retrying} onRetry={() => {
          setRetrying(true);
          setAttempt(value => value + 1);
        }} />}
        {!error && !sheets && <RouteLoading>Loading preview…</RouteLoading>}
        {!error && sheets && (source.website ? <WebsiteSourceText sheets={sheets} /> : pdf
          ? <PdfSourcePreview sheets={sheets} />
          : !sheets.some(sheet => sheet.rows.length)
          ? <p className="workspace-muted">No rows found.</p>
          : sheets.length === 1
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
      </div>
    </dialog>
  );
}

function SheetColumnHeading({ column, open, onOpenChange }: {
  column: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const labelRef = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState(false);

  useEffect(() => {
    const element = labelRef.current;
    if (!element) return;
    const measure = () => setClipped(element.scrollHeight > element.clientHeight + 1);
    const resize = new ResizeObserver(measure);
    measure();
    resize.observe(element);
    return () => resize.disconnect();
  }, [column, clipped]);

  const text = <span ref={labelRef} className="workspace-sheet-heading-label">{column}</span>;
  return <th scope="col" aria-label={column}>
    {clipped ? <DeskNavDisclosure className="workspace-sheet-heading-details" label={text}
      accessibleName={column} showChevron={false} align="start" showOnHover contentKey={column}
      open={open} onOpenChange={onOpenChange}>
      {() => column}
    </DeskNavDisclosure> : text}
  </th>;
}

function SheetRows({ sheet }: { sheet: WorkspaceSheet }) {
  const [page, setPage] = useState(0);
  const [openHeading, setOpenHeading] = useState<number | null>(null);
  const limit = 25;
  const start = page * limit;
  const columns = sheet.rows.reduce((count, row) => Math.max(count, row.length), sheet.headers.length);
  const headings = Array.from({ length: columns }, (_, index) => sheet.headers[index] || `Column ${index + 1}`);
  return (
    <>
      <div className="workspace-table workspace-sheet-rows source-preview-scroll" role="region" aria-label="Source rows" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Data row</th>{headings.map((column, index) => (
            <SheetColumnHeading key={index} column={column} open={openHeading === index}
              onOpenChange={open => setOpenHeading(current => open ? index : current === index ? null : current)} />
          ))}</tr></thead>
          <tbody>{sheet.rows.slice(start, start + limit).map((row, index) => (
            <tr key={index}><th scope="row">{start + index + 1}</th>
              {headings.map((heading, col) => (
                <td key={col}>
                  {heading === DISCOVER_UNI_COURSE_COLUMN && isDiscoverUniCourseUrl(row[col] ?? '')
                    ? <a href={row[col]} target="_blank" rel="noopener noreferrer"
                        aria-label={`View course in data row ${start + index + 1} on Discover Uni`}>View course <ExternalReferenceIcon /></a>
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
          <span>Data rows {start + 1}–{Math.min(start + limit, sheet.rows.length)}</span>
          <button type="button" className="workspace-button" disabled={start + limit >= sheet.rows.length} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </>
  );
}
