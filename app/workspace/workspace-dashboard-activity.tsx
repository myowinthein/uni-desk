'use client';

import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { useAnchoredPopover } from '@/app/components/use-anchored-popover';
import type { StaffDashboardData } from '@/lib/workspace/staff-contracts';

const roles = [['student', 'Student'], ['ai', 'AI'], ['staff', 'Staff']] as const;
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const rateFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const countFormat = new Intl.NumberFormat();

type ChartHint = { start: string; anchor: HTMLButtonElement; mode: 'hover' | 'focus' | 'pinned' };

function activityScale(peak: number) {
  const target = Math.max(2, Math.ceil(peak * 1.1));
  const stepSize = Math.max(1, target / 4);
  const magnitude = 10 ** Math.floor(Math.log10(stepSize));
  const step = magnitude * ([1, 2, 5].find(value => value * magnitude >= stepSize) ?? 10);
  const steps = Math.ceil(target / step);
  return { steps, maximum: steps * step, ticks: Array.from({ length: steps + 1 }, (_, index) => (steps - index) * step) };
}

function shortTime(timestamp: number) {
  return timeFormat.formatToParts(timestamp).filter(part => part.type !== 'dayPeriod').map(part => part.value).join('').trim();
}

export function WorkspaceDashboardActivity({ activity, activityWindow, observedAt }: Pick<StaffDashboardData, 'activity' | 'activityWindow' | 'observedAt'>) {
  const [hint, setHint] = useState<ChartHint | null>(null);
  const hoverClose = useRef<ReturnType<typeof setTimeout>>();
  const hintId = useId();
  const buckets = activityWindow ? activity.map(bucket => ({
    ...bucket, label: timeFormat.formatRange(Date.parse(bucket.start), Date.parse(bucket.end)),
  })) : [];
  const total = buckets.reduce((sum, bucket) => sum + bucket.total, 0);
  const scale = activityScale(buckets.reduce((peak, bucket) => Math.max(peak, bucket.total), 0));
  const elapsedMinutes = activityWindow ? (Date.parse(observedAt) - Date.parse(activityWindow.startedAt)) / 60_000 : 0;
  const rate = rateFormat.format(total / Math.max(1, elapsedMinutes));
  const rateUnit = rate === rateFormat.format(1) ? 'message' : 'messages';
  const axisTimes = [...buckets.map(bucket => bucket.start), observedAt];
  const endLabel = timeFormat.format(Date.parse(observedAt));
  const currentBucket = buckets.find(bucket => bucket.start === hint?.start && bucket.total > 0);
  const bar = hint?.anchor.querySelector<HTMLElement>('.workspace-dashboard-chart-bar') ?? null;
  const openHint = Boolean(currentBucket);
  const tooltip = useAnchoredPopover<HTMLDivElement>(bar, openHint, 'center');

  useEffect(() => () => clearTimeout(hoverClose.current), []);

  useEffect(() => {
    if (!hint || !openHint) return;
    function dismissOutside(event: globalThis.PointerEvent) {
      const target = event.target as Node;
      if (!hint?.anchor.contains(target) && !tooltip.current?.contains(target)) setHint(null);
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) setHint(null);
    }
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('keydown', dismissOnEscape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('keydown', dismissOnEscape);
    };
  }, [hint, openHint, tooltip]);

  function leaveHover() {
    clearTimeout(hoverClose.current);
    hoverClose.current = setTimeout(() => setHint(current => current?.mode === 'hover' ? null : current), 200);
  }

  return <section className="workspace-page-section workspace-card" aria-labelledby="dashboard-activity">
    <header>
      <h2 id="dashboard-activity">Message activity</h2>
      <p>{!activityWindow ? 'Message activity is unavailable.' : total === 0 ? 'No messages yet.'
        : `${rate} ${rateUnit} per minute in ${activityWindow.intervalMinutes}-minute intervals.`}</p>
    </header>
    {activityWindow && total > 0 && <>
      <div className="workspace-dashboard-chart" role="group" aria-label="Message counts by interval"
        style={{ '--activity-bucket-count': buckets.length, '--activity-scale-steps': scale.steps } as CSSProperties}>
        <div className="workspace-dashboard-chart-scale" aria-hidden="true">
          {scale.ticks.map(tick => <span key={tick}>{countFormat.format(tick)}</span>)}
        </div>
        <div className="workspace-dashboard-chart-plot">
          {buckets.map(bucket => {
            const count = countFormat.format(bucket.total);
            const breakdown = roles.map(([role, label]) => `${countFormat.format(bucket[role])} ${label}`).join(', ');
            const description = `${bucket.label}, ${count} ${bucket.total === 1 ? 'message' : 'messages'}, ${breakdown}`;
            const open = currentBucket?.start === bucket.start;
            return <div className="workspace-dashboard-chart-bucket" key={bucket.start}>
              {bucket.total > 0 && <button type="button" className="workspace-dashboard-chart-trigger" aria-label={description}
                aria-expanded={open} aria-controls={open ? hintId : undefined}
                style={{ '--activity-bar-height': `${bucket.total / scale.maximum * 100}%` } as CSSProperties}
                onPointerEnter={event => {
                  if (event.pointerType !== 'mouse') return;
                  clearTimeout(hoverClose.current);
                  const anchor = event.currentTarget;
                  setHint(current => current && current.mode !== 'hover' ? current : { start: bucket.start, anchor, mode: 'hover' });
                }}
                onPointerLeave={event => { if (event.pointerType === 'mouse') leaveHover(); }}
                onFocus={event => {
                  if (event.currentTarget.matches(':focus-visible')) setHint({ start: bucket.start, anchor: event.currentTarget, mode: 'focus' });
                }}
                onBlur={() => setHint(current => current?.start === bucket.start && current.mode === 'focus' ? null : current)}
                onClick={event => {
                  const anchor = event.currentTarget;
                  setHint(current => current?.start === bucket.start && current.mode === 'pinned' ? null : {
                    start: bucket.start, anchor, mode: 'pinned',
                  });
                }}>
                <span className="workspace-dashboard-chart-bar" aria-hidden="true">
                  {roles.map(([role]) => bucket[role] > 0 && <span key={role} data-role={role}
                    style={{ height: `${bucket[role] / bucket.total * 100}%` }} />)}
                </span>
              </button>}
            </div>;
          })}
        </div>
        <div className="workspace-dashboard-chart-times" aria-hidden="true" data-dense={buckets.length > 4 || undefined}>
          {axisTimes.map((time, index) => {
            const first = index === 0;
            const last = index === buckets.length;
            const timestamp = Date.parse(time);
            if (!first && !last && index === buckets.length - 1 && timeFormat.format(timestamp) === endLabel) return null;
            if (last && buckets.length === 1 && timeFormat.format(Date.parse(buckets[0].start)) === endLabel) return null;
            return <span key={time} data-position={first ? 'start' : last ? 'end' : undefined}
              data-stagger={index % 2 === 1 || undefined} style={{ left: `${index / buckets.length * 100}%` }}>
              {(first || last) && <span className="workspace-dashboard-chart-time-full">{timeFormat.format(timestamp)}</span>}
              <span className={first || last ? 'workspace-dashboard-chart-time-short' : undefined}>{shortTime(timestamp)}</span>
            </span>;
          })}
        </div>
      </div>
      <ul className="workspace-dashboard-chart-legend" aria-label="Message roles">
        {roles.map(([role, label]) => <li key={role}><span data-role={role} aria-hidden="true" />{label}</li>)}
      </ul>
      {currentBucket && <div className="desk-nav-disclosure-panel workspace-dashboard-chart-tooltip" id={hintId} ref={tooltip}
        onPointerEnter={() => clearTimeout(hoverClose.current)} onPointerLeave={leaveHover}>
        <strong>{currentBucket.label}</strong>
        <dl className="workspace-dashboard-chart-breakdown">
          {roles.map(([role, label]) => <div key={role}>
            <dt>{label}</dt><dd>{countFormat.format(currentBucket[role])}</dd>
          </div>)}
          <div><dt>Total</dt><dd>{countFormat.format(currentBucket.total)}</dd></div>
        </dl>
      </div>}
    </>}
  </section>;
}
