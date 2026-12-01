'use client';

import { useState, useEffect, useCallback, useContext, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { LeadData } from '@/lib/types';
import { formatDate } from '@/lib/format';
import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';
import { PendingButton } from '@/app/components/PendingButton';
import { LEAD_COLUMNS as COLUMNS, LEAD_SORT_KEYS, leadsToCSV } from '@/lib/leads-csv';
import { AdminWorkspaceContext } from '../workspace';

type LeadResults = { leads: LeadData[]; total: number; totalPages: number };

export default function LeadsPage() {
  const router = useRouter();
  const sessions = useContext(AdminWorkspaceContext)?.sessions;
  const [leads, setLeads] = useState<LeadData[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [sort, setSort] = useState<keyof LeadData>('submittedAt');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [exporting, setExporting] = useState<'CSV' | 'JSON' | 'Excel'>();
  const [exportError, setExportError] = useState('');
  const [exportStatus, setExportStatus] = useState('');
  const limit = 20;

  const latestChat = useMemo(() => {
    const latest = new Map<string, string>();
    for (const session of sessions ?? []) {
      if (!latest.has(session.guestId)) latest.set(session.guestId, session.id);
    }
    return latest;
  }, [sessions]);

  const request = useRef<AbortController | null>(null);

  const fetchLeads = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setLoading(true);
    setLoadError(false);
    try {
      const params = new URLSearchParams({ active: '1',
        page: String(page), limit: String(limit),
        sort, order, search,
      });
      const res = await fetch(`/api/admin/leads?${params}`, { signal });
      if (signal.aborted) return;
      if (res.status === 401) { router.replace('/admin/login'); return; }
      if (!res.ok) throw new Error('Leads request failed');
      const data = await res.json() as LeadResults;
      if (signal.aborted) return;
      const lastPage = Math.max(1, data.totalPages);
      if (page > lastPage) { setPage(lastPage); return; }
      setLeads(data.leads);
      setTotal(data.total);
      setTotalPages(data.totalPages);
    } catch {
      if (!signal.aborted) setLoadError(true);
    } finally {
      if (request.current === controller && !signal.aborted) {
        request.current = null;
        setLoading(false);
      }
    }
  }, [page, sort, order, search, router]);

  useEffect(() => {
    void fetchLeads();
    return () => request.current?.abort();
  }, [fetchLeads]);

  const handleSort = (key: keyof LeadData) => {
    if (sort === key) setOrder((o) => o === 'asc' ? 'desc' : 'asc');
    else { setSort(key); setOrder('asc'); }
    setPage(1);
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setSearch(searchInput.trim());
    setPage(1);
  };

  const fetchAllLeadsForExport = async (): Promise<LeadData[]> => {
    const exportLimit = 100;
    const all: LeadData[] = [];
    let exportPage = 1;
    let pages = 1;
    let expectedTotal: number | undefined;
    do {
      const params = new URLSearchParams({ active: '1',
        page: String(exportPage), limit: String(exportLimit), sort, order, search,
      });
      const res = await fetch(`/api/admin/leads?${params}`);
      if (res.status === 401) router.replace('/admin/login');
      if (!res.ok) throw new Error('Lead export request failed');
      const data = await res.json() as LeadResults;
      expectedTotal ??= data.total;
      if (data.total !== expectedTotal) throw new Error('Lead count changed during export');
      all.push(...data.leads);
      pages = data.totalPages;
      exportPage += 1;
    } while (exportPage <= pages);
    if (all.length !== expectedTotal || new Set(all.map(({ guestId }) => guestId)).size !== all.length) {
      throw new Error('Lead results changed during export');
    }
    return all;
  };

  const withExportedLeads = async (format: NonNullable<typeof exporting>, run: (all: LeadData[]) => void | Promise<void>) => {
    if (exporting) return;
    setExporting(format);
    setExportError('');
    setExportStatus('Preparing download…');
    try {
      const all = total > leads.length ? await fetchAllLeadsForExport() : leads;
      await run(all);
      setExportStatus(`Download started for ${all.length} ${all.length === 1 ? 'lead' : 'leads'}.`);
    } catch {
      setExportStatus('');
      setExportError('Could not prepare the full download. Try exporting again.');
    } finally {
      setExporting(undefined);
    }
  };

  const exportCSV = () => withExportedLeads('CSV', (all) => {
    download(new Blob([leadsToCSV(all)], { type: 'text/csv' }), 'leads.csv');
  });

  const exportJSON = () => withExportedLeads('JSON', (all) => {
    download(new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' }), 'leads.json');
  });

  const exportExcel = () => withExportedLeads('Excel', async (all) => {
    const XLSX = await import('xlsx');
    const rows = all.map((l) =>
      Object.fromEntries(COLUMNS.map((c) => [c.label, c.key === 'submittedAt' ? formatDate(l[c.key], { day: '2-digit', month: 'short', year: 'numeric' }) : l[c.key]]))
    );
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Leads');
    XLSX.writeFile(wb, 'leads.xlsx');
  });

  const download = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  };

  const sortIcon = (key: keyof LeadData) => {
    if (sort !== key) return <span aria-hidden="true" style={{ color: 'var(--text-4)', marginLeft: 4 }}>↕</span>;
    return <span aria-hidden="true" style={{ marginLeft: 4 }}>{order === 'asc' ? '↑' : '↓'}</span>;
  };

  const showResults = !loading && !loadError;

  return (
    <main className="staff-page staff-leads">
      <header className="staff-page-heading">
        <div>
          <h1>Leads</h1>
          {showResults && <p>
            {total} {total === 1 ? 'lead' : 'leads'} {search ? 'match your search' : 'captured'}
          </p>}
        </div>
        <div role="group" aria-label={search ? 'Download matching leads' : 'Download all leads'} className="staff-page-actions">
          <PendingButton onClick={exportCSV} disabled={Boolean(exporting) || !showResults || total === 0}
            pending={exporting === 'CSV'} pendingLabel="Preparing CSV…" className="staff-button">CSV</PendingButton>
          <PendingButton onClick={exportJSON} disabled={Boolean(exporting) || !showResults || total === 0}
            pending={exporting === 'JSON'} pendingLabel="Preparing JSON…" className="staff-button">JSON</PendingButton>
          <PendingButton onClick={exportExcel} disabled={Boolean(exporting) || !showResults || total === 0}
            pending={exporting === 'Excel'} pendingLabel="Preparing Excel…" className="staff-button">Excel</PendingButton>
        </div>
      </header>

      {exportError && <p className="admin-action-error" role="alert">{exportError}</p>}
      <p className={exportStatus ? 'staff-inline-status' : 'sr-only'} role="status">{exportStatus}</p>

      <form onSubmit={handleSearch} className="staff-leads-search">
        <input
          type="search"
          aria-label="Search leads"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search by name, email, country or program…"
          style={{
            minWidth: 0, padding: '8px 12px', fontSize: 13,
            border: '1px solid var(--field-border)', borderRadius: 7,
            fontFamily: 'inherit', color: 'var(--text)', background: 'var(--bg)',
          }}
        />
        <button type="submit" className="desk-primary">
          Search
        </button>
        {search && (
          <button
            type="button"
            onClick={() => { setSearchInput(''); setSearch(''); setPage(1); }}
            className="staff-button"
          >
            Clear
          </button>
        )}
      </form>

      {/* Table */}
      {loading && (
        <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--text-3)', fontSize: 14 }}>
          <SpinnerIcon />
          Loading leads…
        </div>
      )}
      {loadError && (
        <div className="admin-action-error" role="alert">
          Could not load leads.{' '}
          <button type="button" onClick={fetchLeads} className="staff-button">Retry</button>
        </div>
      )}
      <div className="staff-leads-table" role="region" aria-label="Lead results" tabIndex={0}>
        <table aria-busy={loading} style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: 'var(--bg-surface)', borderBottom: '1px solid var(--border)' }}>
              {COLUMNS.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={sort === col.key ? (order === 'asc' ? 'ascending' : 'descending') : undefined}
                  style={{ padding: 0, textAlign: 'left', color: 'var(--text-2)' }}
                >
                  {LEAD_SORT_KEYS.includes(col.key) ? (
                    <button
                      type="button"
                      className="lead-sort-button"
                      onClick={() => handleSort(col.key)}
                      onFocus={(event) => event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })}
                    >
                      {col.label}{sortIcon(col.key)}
                    </button>
                  ) : <span className="staff-lead-column">{col.label}</span>}
                </th>
              ))}
            </tr>
          </thead>
          {showResults && <tbody>
            {leads.length === 0 ? (
              <tr><td colSpan={COLUMNS.length} style={{ padding: '32px', textAlign: 'center', color: 'var(--text-4)' }}>
                {search ? 'No leads match your search.' : 'No leads yet.'}
              </td></tr>
            ) : leads.map((lead, i) => {
              const threadId = latestChat.get(lead.guestId);
              return (
                <tr
                  key={lead.guestId}
                  style={{ borderBottom: '1px solid var(--border)', background: i % 2 === 0 ? 'var(--bg)' : 'var(--bg-hover)' }}
                >
                  {COLUMNS.map((col) => (
                    <td key={col.key} style={{ padding: '10px 14px', color: 'var(--text)', whiteSpace: col.key === 'submittedAt' ? 'nowrap' : 'normal' }}>
                      {col.key === 'submittedAt' ? formatDate(lead[col.key], { day: '2-digit', month: 'short', year: 'numeric' }) : lead[col.key]}
                      {col.key === 'name' && threadId && (
                        <Link className="staff-text-link staff-lead-chat" href={`/admin/sessions/${threadId}`}
                          aria-label={`Latest chat for ${lead.name || 'guest'}`}>Latest chat</Link>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>}
        </table>
      </div>

      {showResults && totalPages > 1 && (
        <div className="staff-pagination">
          <span>Page {page} of {totalPages}</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button onClick={() => setPage(1)} disabled={page === 1} aria-label="First page" className="staff-button">«</button>
            <button onClick={() => setPage((p) => p - 1)} disabled={page === 1} className="staff-button">‹ Prev</button>
            <button onClick={() => setPage((p) => p + 1)} disabled={page === totalPages} className="staff-button">Next ›</button>
            <button onClick={() => setPage(totalPages)} disabled={page === totalPages} aria-label="Last page" className="staff-button">»</button>
          </div>
        </div>
      )}
    </main>
  );
}
