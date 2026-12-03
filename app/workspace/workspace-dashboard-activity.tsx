import type { StaffDashboardData } from '@/lib/workspace/staff-contracts';

const roles = [['student', 'Student'], ['ai', 'AI'], ['staff', 'Staff']] as const;
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const rateFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export function WorkspaceDashboardActivity({ activity, activityWindow, observedAt }: Pick<StaffDashboardData, 'activity' | 'activityWindow' | 'observedAt'>) {
  const buckets = activityWindow ? activity.map(bucket => ({
    ...bucket, label: timeFormat.formatRange(Date.parse(bucket.start), Date.parse(bucket.end)),
  })) : [];
  const total = buckets.reduce((sum, bucket) => sum + bucket.total, 0);
  const highest = Math.max(2, Math.ceil(Math.max(...buckets.map(bucket => bucket.total)) / 2) * 2);
  const elapsedMinutes = activityWindow ? (Date.parse(observedAt) - Date.parse(activityWindow.startedAt)) / 60_000 : 0;
  const rate = total / Math.max(1, elapsedMinutes);

  return <section className="workspace-page-section workspace-card" aria-labelledby="dashboard-activity">
    <header>
      <h2 id="dashboard-activity">Message activity</h2>
      {activityWindow && <p>Since workspace start · {activityWindow.intervalMinutes} min intervals · {rateFormat.format(rate)} messages per minute</p>}
    </header>
    {activityWindow && total ? <>
      <div className="workspace-dashboard-chart" aria-hidden="true">
        <div className="workspace-dashboard-chart-scale"><span>{highest}</span><span>{highest / 2}</span><span>0</span></div>
        <div className="workspace-dashboard-chart-plot">
          {buckets.map(bucket => <div className="workspace-dashboard-chart-bucket" key={bucket.start}
            title={`${bucket.label} · ${bucket.student} student, ${bucket.ai} AI, ${bucket.staff} staff`}>
            {roles.map(([role]) => bucket[role] > 0 && <span key={role} data-role={role} style={{ height: `${bucket[role] / highest * 100}%` }} />)}
          </div>)}
        </div>
        <div className="workspace-dashboard-chart-times"><span>{timeFormat.format(Date.parse(activityWindow.startedAt))}</span><span>{timeFormat.format(Date.parse(observedAt))}</span></div>
      </div>
      <ul className="workspace-dashboard-chart-legend" aria-label="Message roles">
        {roles.map(([role, label]) => <li key={role}><span data-role={role} aria-hidden="true" />{label}</li>)}
      </ul>
      <details className="workspace-dashboard-chart-data">
        <summary>Messages by time</summary>
        <div className="workspace-table desk-dashboard-table" role="region" aria-label="Message counts by time interval" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Time</th>{roles.map(([role, label]) => <th key={role} scope="col">{label}</th>)}<th scope="col">Total</th></tr></thead>
            <tbody>{buckets.map(bucket => <tr key={bucket.start}>
              <th scope="row">{bucket.label}</th>
              {roles.map(([role]) => <td key={role}>{bucket[role]}</td>)}<td>{bucket.total}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </> : <p className="workspace-dashboard-chart-empty">{activityWindow ? 'No messages yet.' : 'Message activity is unavailable.'}</p>}
  </section>;
}
