'use client';

import { useEffect, useState } from 'react';
import { ModelPicker } from '@/app/components/ModelPicker';
import { PendingButton } from '@/app/components/PendingButton';
import { useToast } from '@/app/components/ToastProvider';
import type { ModelId } from '@/app/chat/constants';
import { workspaceApi } from './client-api';

export type WorkspaceModel = { preferred: ModelId | null; platform: ModelId };
export function WorkspaceSettings({ workspaceId, assistToken, readOnly, onSave }: {
  workspaceId?: string; assistToken?: string; readOnly: boolean; onSave: () => void;
}) {
  const showToast = useToast();
  const [saved, setSaved] = useState<WorkspaceModel>();
  const [model, setModel] = useState<ModelId | ''>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    workspaceApi<WorkspaceModel>('/model', { workspaceId, signal: controller.signal })
      .then((state) => { setSaved(state); setModel(state.preferred ?? ''); })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load the workspace model.'); });
    return () => controller.abort();
  }, [workspaceId, attempt]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const state = await workspaceApi<WorkspaceModel>('/model', { workspaceId, assistToken, method: 'PUT', body: { model: model || null } });
      setSaved(state);
      onSave();
      showToast('Default model saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save the model.');
    } finally { setBusy(false); }
  }

  return <section className="workspace-page-section workspace-card">
    <header>
      <h2>Gemini</h2>
      <p>Choose the default for student chats in this workspace.</p>
    </header>
    {saved && <form className="workspace-form" onSubmit={save}>
      <ModelPicker label="Default model" value={model} inherited="Use platform default"
        description={`The platform default is ${saved.platform}.`} onChange={setModel} disabled={readOnly || busy} />
      {!readOnly && <PendingButton type="submit" className="desk-primary" disabled={model === (saved.preferred ?? '')}
        pending={busy} pendingLabel="Saving…">Save default</PendingButton>}
    </form>}
    {!saved && !error && <p role="status">Loading model…</p>}
    {error && <p role="alert" className="workspace-error">{error}{!saved && <> <button type="button" className="workspace-button" onClick={() => setAttempt((n) => n + 1)}>Retry</button></>}</p>}
  </section>;
}
