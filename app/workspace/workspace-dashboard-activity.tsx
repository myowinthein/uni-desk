'use client';

import { useState, type CSSProperties } from 'react';
import { DeskNavDisclosure } from '@/app/components/DeskNavDisclosure';
import type { StaffDashboardData } from '@/lib/workspace/staff-contracts';

const roles = [['student', 'Student'], ['ai', 'AI'], ['staff', 'Staff']] as const;
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const rateFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat();

export function WorkspaceDashboardActivity({ activity, activityWindow, observedAt }: Pick<StaffDashboardData, 'activity' | 'activityWindow' | 'observedAt'>) {
  const [openBucket, setOpenBucket] = useState<string | null>(null);
  const buckets = activityWindow ? activity.map(bucket => ({
    ...bucket, label: timeFormat.formatRange(Date.parse(bucket.start), Date.parse(bucket.end)),
  })) : [];
  const total = buckets.reduce((sum, bucket) => sum + bucket.total, 0);
  const highest = Math.max(2, Math.ceil(Math.max(...buckets.map(bucket => bucket.total)) / 2) * 2);
  const elapsedMinutes = activityWindow ? (Date.parse(observedAt) - Date.parse(activityWindow.startedAt)) / 60_000 : 0;
  const rate = rateFormat.format(total / Math.max(1, elapsedMinutes));
  const rateUnit = rate === rateFormat.format(1) ? 'message' : 'messages';
  const midpoint = Math.floor(buckets.length / 2);
  const firstThird = Math.round(buckets.length / 3);

  return <section className="workspace-page-section workspace-card" aria-labelledby="dashboard-activity">
    <header>
      <h2 id="dashboard-activity">Message activity</h2>
      <p>{!activityWindow ? 'Message activity is unavailable.' : total === 0 ? 'No messages yet.'
        : `Activity averages ${rate} ${rateUnit} per minute across ${activityWindow.intervalMinutes}-minute intervals.`}</p>
    </header>
    {activityWindow && total > 0 && <>
      <div className="workspace-dashboard-chart" role="group" aria-label="Message counts by interval"
        style={{ '--activity-bucket-count': buckets.length } as CSSProperties}>
        <div className="workspace-dashboard-chart-scale" aria-hidden="true"><span>{highest}</span><span>{highest / 2}</span><span>0</span></div>
        <div className="workspace-dashboard-chart-plot">
          {buckets.map(bucket => {
            const count = countFormat.format(bucket.total);
            const breakdown = roles.map(([role, label]) => `${countFormat.format(bucket[role])} ${label}`).join(', ');
            const description = `${bucket.label}, ${count} ${bucket.total === 1 ? 'message' : 'messages'}, ${breakdown}`;
            return <div className="workspace-dashboard-chart-bucket" key={bucket.start}>
              {bucket.total > 0 && <div className="workspace-dashboard-chart-bar" style={{ height: `${bucket.total / highest * 100}%` }}>
                <DeskNavDisclosure className="workspace-dashboard-chart-details" accessibleName={description}
                  contentKey={description} showChevron={false} showOnHover align="start" open={openBucket === bucket.start}
                  onOpenChange={open => setOpenBucket(current => open ? bucket.start : current === bucket.start ? null : current)}
                  label={<>
                    <span className="workspace-dashboard-chart-total" aria-hidden="true">{count}</span>
                    {roles.map(([role]) => bucket[role] > 0 && <span key={role} data-role={role} aria-hidden="true"
                      style={{ height: `${bucket[role] / bucket.total * 100}%` }} />)}
                  </>}>
                  {() => <>
                    <strong>{bucket.label}</strong>
                    <dl className="workspace-dashboard-chart-breakdown">
                      {roles.map(([role, label]) => <div key={role}>
                        <dt>{label}</dt><dd>{countFormat.format(bucket[role])}</dd>
                      </div>)}
                      <div><dt>Total</dt><dd>{count}</dd></div>
                    </dl>
                  </>}
                </DeskNavDisclosure>
              </div>}
            </div>;
          })}
        </div>
        <div className="workspace-dashboard-chart-times" aria-hidden="true">
          <span data-position="start">{timeFormat.format(Date.parse(activityWindow.startedAt))}</span>
          {buckets.length > 1 && <span data-position="middle" style={{ gridColumn: midpoint + 1 }}>
            {timeFormat.format(Date.parse(buckets[midpoint].start))}
          </span>}
          {buckets.length >= 5 && [firstThird, buckets.length - firstThird].map(index =>
            <span key={buckets[index].start} data-position="third" style={{ gridColumn: index + 1 }}>
              {timeFormat.format(Date.parse(buckets[index].start))}
            </span>)}
          <span data-position="end">{timeFormat.format(Date.parse(observedAt))}</span>
        </div>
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
    </>}
  </section>;
}
