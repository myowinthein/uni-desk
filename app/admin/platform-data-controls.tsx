'use client';

import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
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
    if (busy) return;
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
    <button type="button" className="staff-button staff-danger" aria-haspopup="dialog"
      onClick={() => { setError(''); setConfirm(true); }}>Clear all {label}</button>
    {confirm && <ConfirmationDialog title={`Clear all ${label}?`}
      description="This permanently deletes older records as well as active ones."
      confirmLabel={`Clear all ${label}`} pendingLabel="Clearing…" pending={busy} error={error}
      confirmDisabled={Boolean(error)} onCancel={() => setConfirm(false)} onConfirm={clear} />}
  </div>;
}

export function PlatformDataControls({ onUpdate }: { onUpdate: (resource: typeof resources[number][0]) => void }) {
  return <details className="workspace-card platform-data-controls">
    <summary>Public demo data controls</summary>
    <p>These actions remove records across the public demo, including older records outside the active dashboard counts.</p>
    {resources.map(([resource, label]) => <ClearPlatformData key={resource} resource={resource} label={label} onUpdate={onUpdate} />)}
  </details>;
}
