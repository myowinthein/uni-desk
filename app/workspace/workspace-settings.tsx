'use client';

import { useState } from 'react';
import { ModelPicker } from '@/app/components/ModelPicker';
import { PendingButton } from '@/app/components/PendingButton';
import { useToast } from '@/app/components/ToastProvider';
import type { ModelId } from '@/app/chat/constants';
import type { WorkspaceModelState } from '@/lib/workspace/contracts';
import { workspaceApi, type WorkspaceRequestScope } from './client-api';

export function WorkspaceSettings({ saved, scope, readOnly, onSave }: {
  saved: WorkspaceModelState; scope: WorkspaceRequestScope; readOnly: boolean; onSave: (state: WorkspaceModelState) => void;
}) {
  const showToast = useToast();
  const [model, setModel] = useState<ModelId | ''>(saved.preferred ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const unchanged = model === (saved.preferred ?? '');

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (readOnly || busy || unchanged) return;
    setBusy(true); setError('');
    try {
      const state = await workspaceApi<WorkspaceModelState>('/model', { ...scope, method: 'PUT', body: { model: model || null } });
      onSave(state);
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
    <form className="workspace-form" onSubmit={save}>
      <ModelPicker label="Default model" value={model} inherited="Use platform default"
        description={`The platform default is ${saved.platform}.`} onChange={setModel} disabled={readOnly || busy} />
      {!readOnly && <PendingButton type="submit" className="desk-primary" disabled={unchanged}
        pending={busy} pendingLabel="Saving…">Save default</PendingButton>}
    </form>
    {error && <p role="alert" className="workspace-error">{error}</p>}
  </section>;
}
