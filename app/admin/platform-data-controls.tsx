'use client';

import { PendingButton } from '@/app/components/PendingButton';
import { useToast } from '@/app/components/ToastProvider';

import { useState } from 'react';

const resources = [
  ['sessions', 'conversations'], ['leads', 'guest profiles'], ['sources', 'public sources'],
] as const;

function ClearPlatformData({ resource, label, onUpdate }: {
  resource: typeof resources[number][0]; label: string; onUpdate: (resource: typeof resources[number][0]) => void;
}) {
  const showToast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function clear() {
    setBusy(true); setError('');
    try {
      const response = await fetch(`/api/admin/${resource}/clear`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok || !Number.isInteger(result.cleared)) throw new Error();
      showToast(`Removed ${result.cleared} ${result.cleared === 1 ? label.slice(0, -1) : label}.`);
      setConfirm(false);
      onUpdate(resource);
    } catch { setError('Could not confirm deletion. Refresh the dashboard before retrying.'); }
    finally { setBusy(false); }
  }

  return <div className="workspace-actions">
    {confirm ? <>
      <p role="status">Permanently remove all {label}?</p>
      <button type="button" className="staff-button" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
      <PendingButton className="staff-button staff-danger" pending={busy} pendingLabel="Removing…" onClick={clear}>
        Confirm removal
      </PendingButton>
    </> : <button type="button" className="staff-button staff-danger" onClick={() => setConfirm(true)}>Clear all {label}</button>}
    {error && <p role="alert" className="admin-action-error">{error}</p>}
  </div>;
}

export function PlatformDataControls({ onUpdate }: { onUpdate: (resource: typeof resources[number][0]) => void }) {
  return <details className="workspace-card platform-data-controls">
    <summary>Public demo data controls</summary>
    <p>These actions remove records across the public demo, including older records outside the active dashboard counts.</p>
    {resources.map(([resource, label]) => <ClearPlatformData key={resource} resource={resource} label={label} onUpdate={onUpdate} />)}
  </details>;
}
