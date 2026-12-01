'use client';

import { useEffect, useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import { PendingButton } from '@/app/components/PendingButton';

export type ActiveWorkspace = { id: string; name: string; expiresAt: string };

export function WorkspaceSwitcher({ selected = '' }: { selected?: string }) {
  const router = useRouter();
  const id = useId();
  const [items, setItems] = useState<ActiveWorkspace[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await fetch('/api/admin/workspace-overview?directory=1', { signal: controller.signal, cache: 'no-store' });
        if (!response.ok) throw new Error();
        const payload = await response.json() as { workspaces: ActiveWorkspace[] };
        setItems(payload.workspaces);
        setState('ready');
      } catch {
        if (!controller.signal.aborted) {
          setItems([]);
          setState('error');
        }
      } finally {
        if (!controller.signal.aborted) setRetrying(false);
      }
    };
    void refresh();
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 30_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [attempt]);

  return (
    <div className="desk-scope">
      <label htmlFor={id}>View workspace</label>
      <select id={id} value={selected} disabled={state !== 'ready' && !selected}
        onFocus={() => setAttempt((n) => n + 1)} onChange={(event) => {
        const workspace = event.target.value;
        router.push(workspace ? `/admin/workspaces?workspace=${encodeURIComponent(workspace)}` : '/admin');
      }}>
        <option value="">Platform</option>
        {selected && !items.some(({ id }) => id === selected) && <option value={selected}>Selected workspace</option>}
        {items.map(({ id, name, expiresAt }) => (
          <option key={id} value={id}>{name} · {id.slice(0, 5)} · {Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 60_000))} min</option>
        ))}
      </select>
      {state === 'error' && <PendingButton className="staff-button" pending={retrying} pendingLabel="Retrying…"
        onClick={() => { setRetrying(true); setAttempt((current) => current + 1); }}>Retry workspaces</PendingButton>}
    </div>
  );
}
