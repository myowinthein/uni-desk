'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PendingButton } from '@/app/components/PendingButton';
import { adminReadAborted, useAdminData } from './admin-data';

export type ActiveWorkspace = { id: string; name: string; expiresAt: string };

export function WorkspaceSwitcher({ selected = '', fromDashboard = false, compact = false }: {
  selected?: string; fromDashboard?: boolean; compact?: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const admin = useAdminData();
  const [items, setItems] = useState<ActiveWorkspace[]>(() => admin.get('workspace-directory') ?? []);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(() => admin.get('workspace-directory') ? 'ready' : 'loading');
  const [retrying, setRetrying] = useState(false);
  const [now, setNow] = useState(0);

  const refresh = useCallback(async (force = false) => {
    try {
      const result = await admin.read<ActiveWorkspace[]>('workspace-directory', force ? 0 : 30_000, async signal => {
        const response = await admin.request('/api/admin/workspace-overview?directory=1', { signal });
        if (!response.ok) throw new Error();
        return (await response.json()).workspaces;
      });
      setNow(Date.now());
      setItems(result);
      setState('ready');
    } catch (failure) {
      const latest = admin.get<ActiveWorkspace[]>('workspace-directory');
      if (adminReadAborted(failure) && latest) { setItems(latest); setNow(Date.now()); setState('ready'); }
      else if (!adminReadAborted(failure)) setState('error');
    } finally { setRetrying(false); }
  }, [admin]);

  useEffect(() => {
    if (fromDashboard) {
      const apply = () => {
        const next = admin.get<ActiveWorkspace[]>('workspace-directory');
        if (next) { setItems(next); setNow(Date.now()); setState('ready'); }
      };
      apply();
      return admin.watch('workspace-directory', apply);
    }
    void refresh();
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 30_000);
    const visible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [admin, fromDashboard, refresh]);

  const active = items.filter(({ expiresAt }) => Date.parse(expiresAt) > now);

  return (
    <div className={compact ? 'desk-scope desk-scope-compact' : 'desk-scope'}>
      <label htmlFor={id} className={compact ? 'sr-only' : undefined}>View workspace</label>
      <span className="desk-scope-select">
        <select id={id} value={selected} disabled={!fromDashboard && state !== 'ready' && !selected}
          onFocus={() => void refresh()} onChange={(event) => {
            const workspace = event.target.value;
            router.push(workspace ? `/admin/workspaces?workspace=${encodeURIComponent(workspace)}` : '/admin');
          }}>
          <option value="">Platform</option>
          {selected && !active.some(({ id }) => id === selected) && <option value={selected}>Selected workspace</option>}
          {active.map(({ id, name, expiresAt }) => (
            <option key={id} value={id}>{name} · {id.slice(0, 5)} · {Math.max(0, Math.ceil((Date.parse(expiresAt) - (now || Date.now())) / 60_000))} min</option>
          ))}
        </select>
      </span>
      {state === 'error' && <PendingButton className="staff-button" pending={retrying} pendingLabel="Retrying…"
        onClick={() => { setRetrying(true); void refresh(true); }}>Retry workspaces</PendingButton>}
    </div>
  );
}
