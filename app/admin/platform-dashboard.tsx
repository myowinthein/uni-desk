'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { DashboardTotal } from '@/app/workspace/dashboard-total';
import { staffWorkspaceHref } from '@/app/workspace/workspace-navigation';
import { formatRelativeTime } from '@/lib/format';
import type { PlatformWorkspaceActivity } from '@/lib/workspace/platform-activity';

const pageSize = 10;
const byNewest = (a: string | null, b: string | null) => (b ?? '').localeCompare(a ?? '');

function compareWorkspaces(a: PlatformWorkspaceActivity, b: PlatformWorkspaceActivity) {
  return Number(b.chats.waiting > 0) - Number(a.chats.waiting > 0)
    || byNewest(a.lastActiveAt, b.lastActiveAt)
    || byNewest(a.startedAt, b.startedAt)
    || a.id.localeCompare(b.id);
}

function expiresIn(expiresAt: string, now: number) {
  const minutes = Math.ceil((Date.parse(expiresAt) - now) / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} hr ${minutes % 60} min` : `${minutes} min`;
}

type BreakdownItem = { label: string; color: string; count: number };

function ChatDonut({ items, total }: { items: BreakdownItem[]; total: number }) {
  let position = 0;
  const stops = total ? items.map(({ color, count }) => {
    const start = position / total * 100;
    position += count;
    return `${color} ${start}% ${position / total * 100}%`;
  }) : [];

  return <div className="workspace-dashboard-donut platform-dashboard-chat-donut"
    data-empty={!total || undefined} style={{ backgroundImage: total ? `conic-gradient(${stops.join(', ')})` : undefined }}>
    <div className="workspace-dashboard-donut-total">
      <strong>{total.toLocaleString()}</strong>
      <span>Total</span>
    </div>
  </div>;
}

function Breakdown({ id, title, total, items, donut = false, children }: {
  id: string; title: string; total: number; items: BreakdownItem[]; donut?: boolean; children?: ReactNode;
}) {
  return <article className="workspace-card platform-dashboard-chart" aria-labelledby={id}>
    <h3 id={id}>{title}</h3>
    <div className={donut ? 'platform-dashboard-chart-mix' : 'platform-dashboard-chart-body'}>
      {donut ? <ChatDonut items={items} total={total} /> : <>
        <strong className="platform-dashboard-chart-total">{total.toLocaleString()}</strong>
        <div className="platform-dashboard-bar" aria-hidden="true">
          {items.filter(item => item.count > 0).map(item =>
            <span key={item.label} style={{ flexGrow: item.count, backgroundColor: item.color }} />)}
        </div>
      </>}
      <dl className="platform-dashboard-legend">
        {items.map(item => <div key={item.label}>
          <dt><span className="workspace-dashboard-file-swatch" style={{ backgroundColor: item.color }} aria-hidden="true" />{item.label}</dt>
          <dd>{item.count.toLocaleString()}</dd>
        </div>)}
      </dl>
    </div>
    {children}
  </article>;
}

function PlatformOverview({ workspaces }: { workspaces: PlatformWorkspaceActivity[] }) {
  const sum = (select: (workspace: PlatformWorkspaceActivity) => number) =>
    workspaces.reduce((total, workspace) => total + select(workspace), 0);
  const inherited = sum(row => row.sources.inherited);
  const other = sum(row => row.sources.other);
  const sources = [
    { label: 'CSV', color: 'var(--accent)', count: sum(row => row.sources.csv) },
    { label: 'Excel', color: 'var(--success-text)', count: sum(row => row.sources.excel) },
    { label: 'PDF', color: 'var(--text-3)', count: sum(row => row.sources.pdf) },
    { label: 'Web pages', color: 'var(--requested-text)', count: sum(row => row.sources.websites) },
  ];
  if (other > 0) sources.push({ label: 'Other', color: 'var(--field-border)', count: other });
  const chats = [
    { label: 'Active', color: 'var(--accent)', count: sum(row => row.chats.active) },
    { label: 'Ended', color: 'var(--text-3)', count: sum(row => row.chats.ended) },
    { label: 'Empty', color: 'var(--border-md)', count: sum(row => row.chats.empty) },
  ];
  const messages = [
    { label: 'Student', color: 'var(--text-3)', count: sum(row => row.messages.student) },
    { label: 'AI', color: 'var(--accent)', count: sum(row => row.messages.ai) },
    { label: 'Staff', color: 'var(--success-text)', count: sum(row => row.messages.staff) },
  ];

  return <section className="workspace-page-section" aria-labelledby="platform-overview">
    <h2 id="platform-overview">Overview</h2>
    <dl className="workspace-dashboard-totals platform-dashboard-totals">
      <DashboardTotal label="Active workspaces" value={workspaces.length} />
      <DashboardTotal label="Students" value={sum(row => row.students.total)}>
        {sum(row => row.students.participating).toLocaleString()} sent a message
      </DashboardTotal>
    </dl>
    <div className="platform-dashboard-charts">
      <Breakdown id="platform-sources" title="Sources added" total={sum(row => row.sources.total) - inherited} items={sources}>
        <p className="workspace-dashboard-source-summary">
          <strong>{inherited.toLocaleString()}</strong> {inherited === 1 ? 'copy' : 'copies'} from the shared catalog
        </p>
      </Breakdown>
      <Breakdown id="platform-chats" title="Chats" total={sum(row => row.chats.total)} items={chats} donut />
      <Breakdown id="platform-messages" title="Messages" total={sum(row => row.messages.total)} items={messages} />
    </div>
  </section>;
}

export function PlatformDashboard({ workspaces, now }: { workspaces: PlatformWorkspaceActivity[]; now: number }) {
  const [waitingOnly, setWaitingOnly] = useState(false);
  const [page, setPage] = useState(0);
  const active = workspaces.filter(workspace => Date.parse(workspace.expiresAt) > now).sort(compareWorkspaces);
  const waiting = active.reduce((total, workspace) => total + workspace.chats.waiting, 0);
  const rows = waitingOnly ? active.filter(workspace => workspace.chats.waiting > 0) : active;
  const lastPage = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
  const pageIndex = Math.min(page, lastPage);
  const start = pageIndex * pageSize;

  function filterForWaiting(enabled: boolean) {
    setWaitingOnly(enabled);
    setPage(0);
  }

  return <>
    {waiting > 0 && <div className="platform-dashboard-waiting">
      <a href="#active-workspaces" onClick={() => filterForWaiting(true)}>
        Waiting for staff <strong>{waiting.toLocaleString()}</strong>
      </a>
    </div>}
    <PlatformOverview workspaces={active} />
    <section className="workspace-page-section workspace-card" id="active-workspaces" aria-labelledby="active-workspaces-title">
      <header className="workspace-heading-row">
        <h2 id="active-workspaces-title">{waitingOnly ? 'Workspaces waiting for staff' : 'Active workspaces'}</h2>
        {waitingOnly && <button type="button" className="workspace-button" onClick={() => filterForWaiting(false)}>Show all workspaces</button>}
      </header>
      {rows.length === 0 ? <p className="workspace-muted">
        {waitingOnly ? 'No chats waiting for staff.' : 'No active workspaces.'}
      </p> : <div className="workspace-table desk-dashboard-table platform-dashboard-table" role="region" aria-labelledby="active-workspaces-title" tabIndex={0}>
        <table>
          <thead><tr>
            <th scope="col">Organization</th><th scope="col">Students</th><th scope="col">Sources</th>
            <th scope="col">Started chats</th><th scope="col">Waiting</th><th scope="col">Last active</th><th scope="col">Expires in</th>
          </tr></thead>
          <tbody>{rows.slice(start, start + pageSize).map(workspace => (
            <tr key={workspace.id}>
              <th scope="row"><Link href={staffWorkspaceHref('chats', { workspace: workspace.id })}>{workspace.name}</Link></th>
              <td>
                <strong>{workspace.students.total.toLocaleString()}</strong>{' '}
                <small>({workspace.students.participating.toLocaleString()} participated)</small>
              </td>
              <td>
                <strong>{workspace.sources.total.toLocaleString()}</strong>{' '}
                <small>({(workspace.sources.total - workspace.sources.inherited).toLocaleString()} added)</small>
              </td>
              <td>{workspace.chats.started.toLocaleString()}</td>
              <td>{workspace.chats.waiting > 0
                ? <span className="staff-status" data-mode="requested">{workspace.chats.waiting.toLocaleString()}</span> : 0}</td>
              <td>{workspace.lastActiveAt
                ? <time dateTime={workspace.lastActiveAt} title={new Date(workspace.lastActiveAt).toLocaleString()}>{formatRelativeTime(workspace.lastActiveAt)}</time>
                : '—'}</td>
              <td><time dateTime={workspace.expiresAt} title={new Date(workspace.expiresAt).toLocaleString()}>{expiresIn(workspace.expiresAt, now)}</time></td>
            </tr>
          ))}</tbody>
        </table>
      </div>}
      {lastPage > 0 && <nav className="workspace-actions workspace-pagination platform-dashboard-pagination" aria-label="Workspaces pagination">
        <button type="button" className="workspace-button" disabled={pageIndex === 0} onClick={() => setPage(pageIndex - 1)}>Previous</button>
        <span role="status">{start + 1}–{Math.min(start + pageSize, rows.length)} of {rows.length.toLocaleString()}</span>
        <button type="button" className="workspace-button" disabled={pageIndex === lastPage} onClick={() => setPage(pageIndex + 1)}>Next</button>
      </nav>}
    </section>
  </>;
}
