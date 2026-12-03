import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import type { MouseEventHandler, ReactNode } from 'react';
import { PendingButton } from '@/app/components/PendingButton';
import { MODELS } from '@/app/chat/constants';
import { formatRelativeTime } from '@/lib/format';
import type { WorkspaceLifetimeData } from '@/lib/workspace/contracts';
import type { StaffDashboardData, StaffSourceMetrics } from '@/lib/workspace/staff-contracts';
import { WorkspacePage } from './workspace-page';
import { WorkspaceDashboardActivity } from './workspace-dashboard-activity';

const modelLabels: Record<string, string> = {
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite',
  'gemini-3.8-flash': 'Gemini 3.8 Flash',
  local: 'Without Gemini',
};
const purposeLabels = { reply: 'Replies', title: 'Titles', summary: 'Summaries' };
const replyTimeMetrics = [['fastestSeconds', 'Fastest'], ['averageSeconds', 'Average'], ['slowestSeconds', 'Slowest']] as const;
const countFormat = new Intl.NumberFormat();
const rateFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const lifetimeTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const lifetimeTimestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'long' });
const lifetimeOffset = new Intl.DateTimeFormat(undefined, { timeZoneName: 'shortOffset' });
const { timeZone } = lifetimeTime.resolvedOptions();
const [timeZoneRegion, ...timeZonePath] = timeZone.split('/');
const timeZonePlace = timeZoneRegion === 'Etc' ? undefined : timeZonePath.at(-1)?.replaceAll('_', ' ');
const hourMs = 3_600_000;

function count(value: number | null) {
  return value === null ? '—' : countFormat.format(value);
}

function countWithUnit(value: number | undefined, unit: string) {
  return value === undefined ? '—' : `${count(value)} ${unit}${value === 1 ? '' : 's'}`;
}

function rate(value: number | null) {
  return value === null ? '—' : rateFormat.format(value);
}

function replyTime(seconds: number) {
  if (seconds < 1) return 'Under 1 sec';
  return seconds < 60 ? `${rate(seconds)} sec` : `${rate(seconds / 60)} min`;
}

function lifetimeZoneLabel(start: number, maximum: number) {
  const offsets = new Set([start, maximum].map(value =>
    lifetimeOffset.formatToParts(value).find(part => part.type === 'timeZoneName')?.value ?? timeZone));
  const range = [...offsets].join(' to ');
  return timeZonePlace ? `${timeZonePlace} (${range})` : range;
}

function DashboardTotal({ label, value, children }: { label: string; value: number; children: ReactNode }) {
  return <div className="workspace-dashboard-total">
    <dt>{label}</dt><dd className="workspace-dashboard-number">{count(value)}</dd><dd>{children}</dd>
  </div>;
}

function DashboardSources({ sources }: { sources: StaffSourceMetrics }) {
  const storage = sources.bytes === null ? '—' : sources.bytes >= 1_048_576
    ? `${rate(sources.bytes / 1_048_576)} MiB` : `${rate(sources.bytes / 1024)} KiB`;
  return <section className="workspace-page-section workspace-card" aria-labelledby="dashboard-sources">
    <h2 id="dashboard-sources">Source library</h2>
    <dl className="workspace-dashboard-details">
      <div><dt>CSV</dt><dd>{countWithUnit(sources.csv, 'file')} · {countWithUnit(sources.csvRows, 'row')}</dd></div>
      <div><dt>Excel</dt><dd>{countWithUnit(sources.excel, 'file')} · {countWithUnit(sources.excelRows, 'row')}</dd></div>
      <div><dt>PDF</dt><dd>{countWithUnit(sources.pdf, 'file')} · {countWithUnit(sources.pdfPages, 'page')}</dd></div>
      <div><dt>Imported web pages</dt><dd>{count(sources.websites)}</dd></div>
      {sources.other > 0 && <div><dt>Other sources</dt><dd>{count(sources.other)}</dd></div>}
      <div><dt>Shared catalog copies</dt><dd>{count(sources.inherited)}</dd></div>
      <div><dt>Known original file size</dt><dd>{storage}</dd></div>
    </dl>
  </section>;
}

function DashboardLifetime({ lifetime }: { lifetime: WorkspaceLifetimeData }) {
  const ends = Date.parse(lifetime.expiresAt);
  const start = Date.parse(lifetime.startedAt ?? lifetime.expiresAt);
  const maximum = Date.parse(lifetime.maxExpiresAt);
  const left = Math.max(0, Math.ceil((maximum - ends) / hourMs));
  const extensions = lifetime.extensionTimes ?? [];
  const granted = lifetime.startedAt ? Math.max(0, Math.ceil((ends - start - hourMs) / hourMs)) : extensions.length;
  const missing = granted - extensions.length;
  const events = [
    ...(lifetime.startedAt ? [{ at: lifetime.startedAt, label: 'Started' }] : []),
    ...(missing > 0 ? [{ at: null, label: missing === 1 ? 'Extension' : `${count(missing)} extensions` }] : []),
    ...extensions.map(at => ({ at, label: 'Extended by 1 hr' })),
    { at: lifetime.expiresAt, label: 'Expires' },
  ];
  return <section className="workspace-page-section workspace-card" aria-labelledby="dashboard-lifetime">
    <header className="workspace-dashboard-lifetime-heading">
      <h2 id="dashboard-lifetime">Workspace lifetime</h2>
      <span title={timeZone}>{lifetimeZoneLabel(start, maximum)}</span>
    </header>
    <ol className="workspace-dashboard-timeline" role="list">
      {events.map(({ at, label }, index) => <li key={`${at}-${index}`} data-time-unavailable={at === null || undefined}>
        <strong>{label}</strong>
        {at ? <time dateTime={at} title={lifetimeTimestamp.format(Date.parse(at))}>{lifetimeTime.format(Date.parse(at))}</time>
          : <span>Time unavailable</span>}
      </li>)}
    </ol>
    <dl className="workspace-dashboard-lifetime-limits">
      <div><dt>Extensions left</dt><dd>{count(left)}</dd></div>
      <div><dt>Latest expiry</dt><dd><time dateTime={lifetime.maxExpiresAt} title={lifetimeTimestamp.format(maximum)}>{lifetimeTime.format(maximum)}</time></dd></div>
    </dl>
  </section>;
}

function DashboardChatMix({ conversations: { active, ai, staff, waiting } }: Pick<StaffDashboardData, 'conversations'>) {
  const aiEnd = active ? (ai / active) * 100 : 0;
  const staffEnd = active ? ((ai + staff) / active) * 100 : 0;
  const backgroundImage = active ? `conic-gradient(
    var(--accent) 0% ${aiEnd}%,
    var(--success-text) ${aiEnd}% ${staffEnd}%,
    var(--requested-text) ${staffEnd}% 100%
  )` : undefined;

  return <div className="workspace-dashboard-chat-mix">
    <div className="workspace-dashboard-donut" style={{ backgroundImage }}>
      <div className="workspace-dashboard-donut-total">
        <strong>{count(active)}</strong>
        <span>{active === 1 ? 'Active chat' : 'Active chats'}</span>
      </div>
    </div>
    <dl className="workspace-dashboard-chat-legend">
      <div data-mode="ai"><dt>AI handling</dt><dd>{count(ai)}</dd></div>
      <div data-mode="human"><dt>Staff handling</dt><dd>{count(staff)}</dd></div>
      <div data-mode="requested"><dt>Waiting for staff</dt><dd>{count(waiting)}</dd></div>
    </dl>
  </div>;
}

function DashboardReplyTimes({ replyTimes }: Pick<StaffDashboardData, 'replyTimes'>) {
  const columns = ([['ai', 'AI'], ['staff', 'Staff']] as const).map(([role, label]) => ({
    role, label, timing: replyTimes.find(item => item.role === role),
  }));

  return <table className="workspace-dashboard-reply-times" aria-label="Reply times">
    <thead><tr>
      <th scope="col">Reply time</th>
      {columns.map(({ role, label, timing }) => <th key={role} scope="col">
        <ReplyCountHint label={label} samples={timing?.samples ?? 0} />
      </th>)}
    </tr></thead>
    <tbody>{replyTimeMetrics.map(([metric, label]) => <tr key={metric} data-metric={metric}>
      <th scope="row">{label}</th>
      {columns.map(({ role, timing }) => {
        const seconds = timing?.[metric];
        return <td key={role}>{seconds === undefined ? '—' : replyTime(seconds)}</td>;
      })}
    </tr>)}</tbody>
  </table>;
}

function ReplyCountHint({ label, samples }: { label: string; samples: number }) {
  const id = useId();
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') setDismissed(true);
    }
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, []);

  return <span className="workspace-dashboard-reply-count" onPointerEnter={() => setDismissed(false)}>
    <span tabIndex={0} aria-describedby={id} onFocus={() => setDismissed(false)}>{label}</span>
    <span className="chat-icon-label" id={id} role="tooltip" hidden={dismissed}>
      {count(samples)} measured {samples === 1 ? 'reply' : 'replies'}
    </span>
  </span>;
}

function DashboardGemini({ gemini, replyModels }: Pick<StaffDashboardData, 'gemini' | 'replyModels'>) {
  const requests = gemini?.reduce((total, item) => total + item.requests, 0) ?? 0;
  const measured = gemini?.reduce((total, item) => total + item.measured, 0) ?? 0;
  const usedModels = [...new Set([...MODELS, ...Object.keys(replyModels).filter(model => model !== 'unknown')])];
  return <section className="workspace-page-section workspace-card" aria-labelledby="dashboard-gemini">
    <header><h2 id="dashboard-gemini">AI usage</h2><p>Model totals cover replies with a recorded model. Request counts include retries.</p></header>
    <dl className="workspace-dashboard-reply-models" aria-label="AI replies by model">
      {usedModels.map(model => <div key={model}>
        <dt>{modelLabels[model] ?? model}</dt><dd>{count(replyModels[model] ?? 0)} {replyModels[model] === 1 ? 'reply' : 'replies'}</dd>
      </div>)}
    </dl>
    {gemini?.length ? <>
      <div className="workspace-table desk-dashboard-table" role="region" aria-label="Gemini usage by task and model" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Task</th><th scope="col">Model</th><th scope="col">Requests</th><th scope="col">Failed</th>
            <th scope="col">Input tokens</th><th scope="col">Output tokens</th><th scope="col">Total tokens</th></tr></thead>
          <tbody>{gemini.map(row => <tr key={`${row.purpose}-${row.model}`}>
            <th scope="row">{purposeLabels[row.purpose]}</th><td>{modelLabels[row.model] ?? row.model}</td>
            <td>{count(row.requests)}</td><td>{count(row.failures)}</td><td>{count(row.inputTokens)}</td>
            <td>{count(row.outputTokens)}</td><td>{count(row.totalTokens)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {measured < requests && <p className="workspace-muted">Token totals cover {count(measured)} of {count(requests)} requests.</p>}
    </> : <p className="workspace-muted">{gemini === null ? 'Gemini request tracking is unavailable for this workspace.' : 'Model requests will appear here as they’re recorded.'}</p>}
  </section>;
}

export function WorkspaceDashboard({ name, data, lifetime, refreshing, onRefresh, chatHref, onChatClick }: {
  name?: string;
  data: StaffDashboardData;
  lifetime?: WorkspaceLifetimeData;
  refreshing: boolean;
  onRefresh: () => void;
  chatHref: (conversationId: string) => string;
  onChatClick: MouseEventHandler<HTMLAnchorElement>;
}) {
  const { students, conversations, messages, sources, waiting, recent } = data;
  return <WorkspacePage title="Workspace dashboard" description={name}
    action={<PendingButton className="workspace-button" pending={refreshing} pendingLabel="Refreshing…" onClick={onRefresh}>Refresh</PendingButton>}>
    <dl className="workspace-dashboard-totals" aria-label="Workspace totals">
      <DashboardTotal label="Students" value={students.total}>{count(students.participating)} have sent a message</DashboardTotal>
      <DashboardTotal label="Conversations" value={conversations.total}>
        {count(conversations.active)} active · {count(conversations.ended)} ended · {count(conversations.empty)} empty
      </DashboardTotal>
      <DashboardTotal label="Messages" value={messages.total}>
        {count(messages.student)} student · {count(messages.ai)} AI · {count(messages.staff)} staff
      </DashboardTotal>
      <DashboardTotal label="Sources" value={sources.total}>
        {count(sources.enabled)} enabled · {count(sources.total - sources.enabled)} disabled
      </DashboardTotal>
    </dl>
    <div className="workspace-dashboard-grid workspace-dashboard-insights">
      <WorkspaceDashboardActivity activity={data.activity} activityWindow={data.activityWindow} observedAt={data.observedAt} />
      <section className="workspace-page-section workspace-card" aria-labelledby="dashboard-handling">
        <h2 id="dashboard-handling">Chat handling</h2>
        <DashboardChatMix conversations={conversations} />
        <DashboardReplyTimes replyTimes={data.replyTimes} />
        {waiting.length > 0 && <ul className="workspace-dashboard-queue" aria-label="Chats waiting for staff">
          {waiting.map(row => <li key={row.id}>
            <Link href={chatHref(row.id)} onClick={onChatClick}>{row.studentName} · {row.title || 'Untitled chat'}</Link>
            <time dateTime={row.requestedAt} title={new Date(row.requestedAt).toLocaleString()}>{formatRelativeTime(row.requestedAt)}</time>
          </li>)}
        </ul>}
      </section>
    </div>
    <section className="workspace-page-section workspace-card" aria-labelledby="dashboard-recent">
      <header>
        <h2 id="dashboard-recent">Recent student activity</h2>
        <p>{students.participating ? `${rate(students.conversationsPerStudent)} conversations and ${rate(students.messagesPerStudent)} messages sent per participating student.`
          : 'Conversations appear here after a student sends a message.'}</p>
      </header>
      {recent.length > 0 && <div className="workspace-table desk-dashboard-table workspace-dashboard-recent" role="region" aria-label="Recent student activity" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Student</th><th scope="col">Conversation</th><th scope="col">Latest student message</th><th scope="col">Last active</th></tr></thead>
          <tbody>{recent.map(row => <tr key={row.id}>
            <th scope="row">{row.studentName}</th>
            <td><Link href={chatHref(row.id)} onClick={onChatClick}>{row.title || 'Untitled chat'}</Link></td>
            <td className="workspace-dashboard-preview">{row.preview}</td>
            <td><time dateTime={row.lastActiveAt} title={new Date(row.lastActiveAt).toLocaleString()}>{formatRelativeTime(row.lastActiveAt)}</time></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
    <div className="workspace-dashboard-grid">
      <DashboardSources sources={sources} />
      {lifetime && <DashboardLifetime lifetime={lifetime} />}
    </div>
    <DashboardGemini gemini={data.gemini} replyModels={data.replyModels} />
  </WorkspacePage>;
}
