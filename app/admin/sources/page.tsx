'use client';

import { useState, useEffect, useId, useRef } from 'react';
import { TabList, TabPanel } from '@/app/components/Tabs';
import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';
import { formatDate } from '@/lib/format';
import { xlsxToCSV } from '@/lib/xlsx-utils';
import type { SourceEntry } from '@/lib/types';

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

function SourceModal({ src, onClose }: { src: SourceEntry; onClose: () => void }) {
  const [sheets, setSheets] = useState<SheetData[]>([]);
  const [activeSheet, setActiveSheet] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const dialog = useRef<HTMLDialogElement>(null);
  const tabId = useId();

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setActiveSheet(0);
    fetch(`/api/sources/${src.id}/rows`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not load source rows');
        const data = await response.json();
        if (controller.signal.aborted) return;
        setSheets(data.type === 'multi-sheet' ? data.sheets : [{ name: '', headers: data.headers, rows: data.rows }]);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load source rows. Close the preview and try again.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [src.id]);

  const current = sheets[activeSheet];
  const totalRows = sheets.reduce((sum, sheet) => sum + sheet.rows.length, 0);
  const table = current?.rows.length
    ? <SheetTable key={activeSheet} headers={current.headers} rows={current.rows} />
    : <p style={{ padding: 24, color: 'var(--text-3)' }}>No rows found.</p>;

  return (
    <dialog
      ref={dialog}
      className="source-preview"
      aria-labelledby={`${tabId}-title`}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '16px 20px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
        <div style={{ minWidth: 0 }}>
          <h2 id={`${tabId}-title`} style={{ margin: 0, fontSize: 15, fontWeight: 600, overflowWrap: 'anywhere' }}>{src.filename}</h2>
          {!loading && !error && (
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
              {formatRows(totalRows)} rows total · {sheets.length} sheet{sheets.length !== 1 ? 's' : ''}
            </div>
          )}
        </div>
        <button
          type="button"
          aria-label="Close source preview"
          onClick={() => dialog.current?.close()}
          style={{ minWidth: 28, minHeight: 28, border: 'none', background: 'transparent', color: 'var(--text-3)', fontSize: 22, lineHeight: 1 }}
        >
          ×
        </button>
      </div>

      {loading ? (
        <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 24, color: 'var(--text-3)', fontSize: 14 }}>
          <SpinnerIcon />
          Loading rows…
        </div>
      ) : error ? (
        <p className="admin-action-error" role="alert">{error}</p>
      ) : sheets.length > 1 ? (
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
    </dialog>
  );
}

export default function SourcesPage() {
  const [sources, setSources] = useState<SourceEntry[]>([]);
  const [isLoadingSources, setIsLoadingSources] = useState(true);
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'converting' | 'uploading'>('idle');
  const [uploadError, setUploadError] = useState('');
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const [viewSource, setViewSource] = useState<SourceEntry | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const focusRemoveId = useRef<string | null>(null);

  const isUploading = uploadStatus !== 'idle';

  useEffect(() => {
    setIsLoadingSources(true);
    fetch('/api/sources')
      .then((r) => r.json())
      .then((data) => { if (Array.isArray(data)) setSources(data); })
      .catch(() => {})
      .finally(() => setIsLoadingSources(false));
  }, []);

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');

    if (sources.some((s) => s.filename === file.name)) {
      setUploadError(`"${file.name}" is already in your sources. Remove it first or rename the file.`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    try {
      let csv: string;
      if (file.name.toLowerCase().endsWith('.csv')) {
        setUploadStatus('converting');
        csv = await file.text();
      } else {
        setUploadStatus('converting');
        const XLSX = await import('xlsx');
        const arrayBuffer = await file.arrayBuffer();
        const workbook = XLSX.read(arrayBuffer, { type: 'array', cellDates: true });
        csv = xlsxToCSV(XLSX, workbook);
      }

      setUploadStatus('uploading');
      const resp = await fetch('/api/sources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.name, csv }),
      });
      if (!resp.ok) { setUploadError('Upload failed. Please try again.'); return; }
      const updated = await resp.json();
      if (Array.isArray(updated)) setSources(updated);
    } catch (err) {
      console.error('Upload error:', err);
      setUploadError('Upload failed. Please try again.');
    } finally {
      setUploadStatus('idle');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const setRemoveActionRef = (id: string, button: HTMLButtonElement | null) => {
    if (!button || focusRemoveId.current !== id) return;
    focusRemoveId.current = null;
    button.focus();
  };

  const handleRemove = async (id: string) => {
    if (pendingRemoveId !== id) {
      focusRemoveId.current = id;
      setPendingRemoveId(id);
      return;
    }
    setPendingRemoveId(null);
    setUploadError('');
    try {
      const resp = await fetch(`/api/sources/${id}`, { method: 'DELETE' });
      if (!resp.ok) { setUploadError('Failed to remove source. Please try again.'); return; }
      const updated = await resp.json();
      if (Array.isArray(updated)) setSources(updated);
    } catch {
      setUploadError('Network error. Failed to remove source.');
    }
  };

  const uploadLabel =
    uploadStatus === 'converting' ? 'Converting…' :
    uploadStatus === 'uploading'  ? 'Uploading…'  : 'Add source';

  return (
    <>
      {viewSource && <SourceModal src={viewSource} onClose={() => setViewSource(null)} />}
      <div
        style={{
          flex: 1, overflowY: 'auto', padding: 24,
          display: 'flex', flexDirection: 'column', gap: 16,
          maxWidth: 820, width: '100%', margin: '0 auto', boxSizing: 'border-box',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>Sources</div>
          <button
            type="button"
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
            style={{
              padding: '9px 16px', fontSize: 14, fontWeight: 500,
              background: '#2563eb', opacity: isUploading ? 0.6 : 1,
              color: '#ffffff', border: 'none', borderRadius: 8,
              cursor: isUploading ? 'not-allowed' : 'pointer',
            }}
          >
            {uploadLabel}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            onChange={handleFileSelected}
            disabled={isUploading}
            hidden
          />
        </div>
        {uploadError && (
          <div role="alert" style={{ fontSize: 13, color: 'var(--danger)', background: 'var(--danger-bg)', border: '1px solid var(--danger-br)', borderRadius: 7, padding: '8px 12px', overflowWrap: 'anywhere' }}>
            {uploadError}
          </div>
        )}

        {isLoadingSources ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '24px 0', color: 'var(--text-4)', fontSize: 14 }}>
            <SpinnerIcon />
            Loading sources…
          </div>
        ) : sources.length > 0 ? (
          <div className="sources-list">
            <div className="source-list-row source-list-header">
              <div>Filename</div><div>Upload date</div><div>Rows</div><div />
            </div>
            {sources.map((src) => (
              <div
                key={src.id}
                className="source-list-row"
              >
                <div className="source-list-filename">{src.filename}</div>
                <div className="source-list-meta"><span>Upload date</span>{formatDate(src.uploadedAt, { year: 'numeric', month: 'short', day: 'numeric' })}</div>
                <div className="source-list-meta"><span>Rows</span>{formatRows(src.rowCount)}</div>
                <div className="source-list-actions">
                  <button onClick={() => setViewSource(src)} style={{ padding: '6px 12px', fontSize: 13, background: 'var(--bg)', color: 'var(--text-2)', border: '1px solid var(--border-md)', borderRadius: 6, cursor: 'pointer' }}>View</button>
                  {pendingRemoveId === src.id ? (
                    <>
                      <span style={{ fontSize: 12, color: 'var(--text-3)', alignSelf: 'center' }}>Remove this source?</span>
                      <button ref={(button) => setRemoveActionRef(src.id, button)} onClick={() => {
                        focusRemoveId.current = src.id;
                        setPendingRemoveId(null);
                      }} style={{ padding: '6px 12px', fontSize: 13, background: 'var(--bg)', color: 'var(--text-2)', border: '1px solid var(--border-md)', borderRadius: 6, cursor: 'pointer' }}>Cancel</button>
                      <button onClick={() => handleRemove(src.id)} style={{ padding: '6px 12px', fontSize: 13, background: '#b91c1c', color: '#ffffff', border: 'none', borderRadius: 6, cursor: 'pointer' }}>Remove</button>
                    </>
                  ) : (
                    <button ref={(button) => setRemoveActionRef(src.id, button)} onClick={() => handleRemove(src.id)} style={{ padding: '6px 12px', fontSize: 13, background: 'var(--bg)', color: 'var(--danger)', border: '1px solid var(--field-border)', borderRadius: 6, cursor: 'pointer' }}>Remove</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '60px 24px', color: 'var(--text-4)', fontSize: 15, textAlign: 'center' }}>
            No sources uploaded yet. Use &quot;Add source&quot; to upload one.
          </div>
        )}
      </div>

    </>
  );
}
