'use client';

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ModelPicker } from '@/app/components/ModelPicker';
import { PendingButton } from '@/app/components/PendingButton';
import { RouteLoading } from '@/app/components/RouteLoading';
import { useToast } from '@/app/components/ToastProvider';
import { canRetryDatabaseResponse } from '@/app/workspace/client-api';
import { WorkspaceRetryFeedback } from '@/app/workspace/workspace-feedback';
import { defaultGeminiModel } from '@/lib/gemini-models';
import type { PlatformGeminiModel } from '@/lib/gemini-platform-model';
import { useAdminData } from '../admin-data';

const endpoint = '/api/admin/gemini/model';

export function PlatformModelForm({ loadingCredentials, connectionError, testConnection, children }: {
  loadingCredentials: boolean; connectionError: string; testConnection: ReactNode; children: ReactNode;
}) {
  const admin = useAdminData();
  const showToast = useToast();
  const [saved, setSaved] = useState<PlatformGeminiModel>();
  const [model, setModel] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const read = useCallback(async (signal?: AbortSignal): Promise<PlatformGeminiModel> => {
    const response = await admin.request(endpoint, { signal });
    if (!response.ok) throw new Error('Could not load the platform default model.');
    return response.json();
  }, [admin]);

  useEffect(() => {
    const controller = new AbortController();
    void read(controller.signal).then(result => {
      if (controller.signal.aborted) return;
      setSaved(result);
      setModel(result.preferred ?? '');
      setLoadError(false);
    }).catch(() => {
      if (!controller.signal.aborted) setLoadError(true);
    }).finally(() => {
      if (!controller.signal.aborted) setRetrying(false);
    });
    return () => controller.abort();
  }, [attempt, read]);

  const unchanged = model === (saved?.preferred ?? '');
  const loading = loadingCredentials || (!saved && !loadError);

  function reportSaved(result: PlatformGeminiModel) {
    setSaved(result);
    setModel(result.preferred ?? '');
    showToast('Platform default model saved.');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saved || unchanged || saving) return;
    const preferred = model || null;
    setSaving(true);
    setError('');
    try {
      const response = await admin.request(endpoint, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: preferred }),
      });
      const result = await response.json();
      if (response.ok) reportSaved(result);
      else if (canRetryDatabaseResponse(response)) throw new Error(result.error);
      else setError(result.error ?? 'Could not save the platform default model.');
    } catch (failure) {
      const current = await read().catch(() => null);
      if (current && current.preferred === preferred) reportSaved(current);
      else {
        if (current) setSaved(current);
        setError(failure instanceof Error ? failure.message : 'Could not save the platform default model.');
      }
    } finally { setSaving(false); }
  }

  if (loading) return <RouteLoading>Loading Gemini settings…</RouteLoading>;

  return <>
    {children}
    <form className="workspace-form" aria-label="Platform default model" onSubmit={save}>
      {saved && <ModelPicker label="Default model" value={model} inherited={`Use source default (${defaultGeminiModel})`}
        onChange={setModel} disabled={saving} />}
      {loadError && <WorkspaceRetryFeedback message="Could not load the platform default model." retrying={retrying}
        onRetry={() => { setRetrying(true); setAttempt(value => value + 1); }} />}
      {error && <p className="workspace-error" role="alert">{error}</p>}
      {connectionError && <p className="workspace-error" role="alert">{connectionError}</p>}
      {(saved || testConnection) && <div className="workspace-actions gemini-settings-actions">
        {saved && <PendingButton type="submit" className="desk-primary" disabled={unchanged} pending={saving} pendingLabel="Saving…">
          Save default
        </PendingButton>}
        {testConnection}
      </div>}
    </form>
  </>;
}
