import type { StaffDashboardData, StaffMessageCounts } from '@/lib/workspace/staff-contracts';

const bucketMs = 5 * 60_000;
const hourMs = 12 * bucketMs;
const roles = [['student', 'Student'], ['ai', 'AI'], ['staff', 'Staff']] as const;
const empty: StaffMessageCounts = { total: 0, student: 0, ai: 0, staff: 0 };
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const rateFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export function WorkspaceDashboardActivity({ rows, observedAt, startedAt }: {
  rows: StaffDashboardData['activity']; observedAt: string; startedAt?: string;
}) {
  const end = Date.parse(observedAt);
  const start = Math.max(end - hourMs, startedAt ? Date.parse(startedAt) : end - hourMs);
  const byStart = new Map(rows.map(row => [Date.parse(row.start), row]));
  const firstBucket = Math.floor(start / bucketMs) * bucketMs;
  const buckets = Array.from({ length: 1 + Math.floor((end - firstBucket) / bucketMs) }, (_, index) => {
    const at = firstBucket + index * bucketMs;
    return { at, ...(byStart.get(at) ?? empty) };
  });
  const total = buckets.reduce((sum, bucket) => sum + bucket.total, 0);
  const highest = Math.max(2, Math.ceil(Math.max(...buckets.map(bucket => bucket.total)) / 2) * 2);
  const rate = total / Math.max(1, (end - start) / 60_000);

  return <section className="workspace-page-section workspace-card" aria-labelledby="dashboard-activity">
    <header><h2 id="dashboard-activity">Message activity</h2><p>Past hour · {rateFormat.format(rate)} messages per minute</p></header>
    {total ? <>
      <div className="workspace-dashboard-chart" aria-hidden="true">
        <div className="workspace-dashboard-chart-scale"><span>{highest}</span><span>{highest / 2}</span><span>0</span></div>
        <div className="workspace-dashboard-chart-plot">
          {buckets.map(bucket => <div className="workspace-dashboard-chart-bucket" key={bucket.at}
            title={`${timeFormat.format(bucket.at)} · ${bucket.student} student, ${bucket.ai} AI, ${bucket.staff} staff`}>
            {roles.map(([role]) => bucket[role] > 0 && <span key={role} data-role={role} style={{ height: `${bucket[role] / highest * 100}%` }} />)}
          </div>)}
        </div>
        <div className="workspace-dashboard-chart-times"><span>{timeFormat.format(start)}</span><span>{timeFormat.format(end)}</span></div>
      </div>
      <ul className="workspace-dashboard-chart-legend" aria-label="Message roles">
        {roles.map(([role, label]) => <li key={role}><span data-role={role} aria-hidden="true" />{label}</li>)}
      </ul>
      <details className="workspace-dashboard-chart-data">
        <summary>Messages by time</summary>
        <div className="workspace-table desk-dashboard-table" role="region" aria-label="Message counts in five-minute intervals" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Time</th>{roles.map(([role, label]) => <th key={role} scope="col">{label}</th>)}<th scope="col">Total</th></tr></thead>
            <tbody>{buckets.map(bucket => <tr key={bucket.at}>
              <th scope="row"><time dateTime={new Date(bucket.at).toISOString()}>{timeFormat.format(bucket.at)}</time></th>
              {roles.map(([role]) => <td key={role}>{bucket[role]}</td>)}<td>{bucket.total}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </> : <p className="workspace-dashboard-chart-empty">No messages in the past hour.</p>}
  </section>;
}
