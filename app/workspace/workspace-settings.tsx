'use client';

import { useState, type ReactNode } from 'react';
import { ModelPicker } from '@/app/components/ModelPicker';
import { PendingButton } from '@/app/components/PendingButton';
import { useToast } from '@/app/components/ToastProvider';
import { isAvailableGeminiModel, type ModelId } from '@/lib/gemini-models';
import type { WorkspaceModelState } from '@/lib/workspace/contracts';
import { workspaceApi, type WorkspaceRequestScope } from './client-api';

export function WorkspaceSettingsCard({ children }: { children: ReactNode }) {
  return <section className="workspace-page-section workspace-card">
    <header>
      <h2>Gemini</h2>
      <p>Choose the default for student chats in this workspace.</p>
    </header>
    {children}
  </section>;
}

export function WorkspaceSettings({ saved, scope, readOnly, onSave, loadError }: {
  saved: WorkspaceModelState; scope: WorkspaceRequestScope; readOnly: boolean; onSave: (state: WorkspaceModelState) => void; loadError?: ReactNode;
}) {
  const showToast = useToast();
  const [model, setModel] = useState<ModelId | ''>(saved.preferred ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const models = saved.models ?? [];
  const selected = isAvailableGeminiModel(model, models) ? model : '';
  const platformLabel = models.find(({ id }) => id === saved.platform)?.label ?? saved.platform;
  const unchanged = selected === (saved.preferred ?? '');

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (readOnly || busy || unchanged || !models.length) return;
    setBusy(true); setError('');
    try {
      const state = await workspaceApi<WorkspaceModelState>('/model', { ...scope, method: 'PUT', body: { model: selected || null } });
      onSave(state);
      showToast('Student chat model saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Couldn’t save the model.');
    } finally { setBusy(false); }
  }

  return <WorkspaceSettingsCard>
    <form className="workspace-form" onSubmit={save}>
      <ModelPicker label="Chat model" models={models} value={selected} inherited={`Use platform default (${platformLabel})`}
        onChange={setModel} disabled={readOnly || busy || !models.length} />
      {error && <p role="alert" className="workspace-error">{error}</p>}
      <PendingButton type="submit" className="desk-primary" disabled={readOnly || unchanged || !models.length}
        pending={busy} pendingLabel="Saving…">Save changes</PendingButton>
    </form>
    {loadError}
  </WorkspaceSettingsCard>;
}
