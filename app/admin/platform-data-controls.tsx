'use client';

import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { useToast } from '@/app/components/ToastProvider';

import { useState } from 'react';

export function PlatformDataControls({ onUpdate }: { onUpdate: () => void }) {
  const showToast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function clear() {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/admin/sources/clear', { method: 'POST' });
      const result = await response.json();
      if (!response.ok || !Number.isInteger(result.cleared)) throw new Error();
      showToast(`Removed ${result.cleared} ${result.cleared === 1 ? 'source' : 'sources'}.`);
      setConfirm(false);
      onUpdate();
    } catch { setError('Could not confirm deletion. Refresh the dashboard before retrying.'); }
    finally { setBusy(false); }
  }

  return <details className="workspace-card platform-data-controls">
    <summary>Shared catalog maintenance</summary>
    <div className="workspace-actions">
      <button type="button" className="staff-button staff-danger" aria-haspopup="dialog"
        onClick={() => { setError(''); setConfirm(true); }}>Clear shared catalog</button>
      {confirm && <ConfirmationDialog title="Clear the shared catalog?"
        description="This permanently deletes every shared catalog source. Existing workspaces keep their copies."
        confirmLabel="Clear shared catalog" pendingLabel="Clearing…" pending={busy} error={error}
        confirmDisabled={Boolean(error)} onCancel={() => setConfirm(false)} onConfirm={clear} />}
    </div>
  </details>;
}
