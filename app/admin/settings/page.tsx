'use client';

import { useEffect, useRef, useState } from 'react';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { FieldError } from '@/app/components/FieldError';
import { ModelPicker } from '@/app/components/ModelPicker';
import { PendingButton } from '@/app/components/PendingButton';
import { RouteLoading } from '@/app/components/RouteLoading';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { WorkspaceRetryFeedback } from '@/app/workspace/workspace-feedback';
import { WorkspacePage } from '@/app/workspace/workspace-page';
import { geminiKeyError } from '@/lib/gemini-key-format';
import { isAvailableGeminiModel, type GeminiSettingsView } from '@/lib/gemini-models';
import { AccountSecurity } from './account-security';
import { GeminiModelCatalog, type ModelEdit } from './gemini-model-catalog';
import { adminReadAborted, useAdminData } from '../admin-data';

export default function AdminSettingsPage() {
  const showToast = useToast();
  const admin = useAdminData();
  const [state, setState] = useState(() => admin.get<GeminiSettingsView>('gemini'));
  const [model, setModel] = useState(state?.model ?? '');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'test' | 'save' | 'remove' | 'catalog' | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const geminiHeading = useRef<HTMLHeadingElement>(null);
  const validation = useFieldValidation({ key: geminiKeyError(key) });
  const hasNewKey = Boolean(key.trim());
  const models = state?.models ?? [];
  const changed = state !== undefined && isAvailableGeminiModel(model, models) && (model !== state.model || hasNewKey);

  useEffect(() => {
    let disposed = false;
    const previousModel = admin.get<GeminiSettingsView>('gemini')?.model ?? '';
    void admin.read<GeminiSettingsView>('gemini', attempt ? 0 : 30_000, async signal => {
      const response = await admin.request('/api/admin/gemini', { signal });
      if (!response.ok) throw new Error();
      return response.json();
    }).then(data => {
      if (disposed) return;
      setState(data);
      setModel(current => current === previousModel || !isAvailableGeminiModel(current, data.models) ? data.model : current);
      setLoadError(false);
    }).catch(failure => {
      if (!disposed && !adminReadAborted(failure)) setLoadError(true);
    }).finally(() => { if (!disposed) setRetrying(false); });
    return () => { disposed = true; };
  }, [admin, attempt]);

  function refresh() {
    setRetrying(true);
    setAttempt(value => value + 1);
  }

  function acceptSettings(next: GeminiSettingsView) {
    admin.set('gemini', next);
    setState(next);
    setModel(current => isAvailableGeminiModel(current, next.models) ? current : next.model);
  }

  async function update(action: 'save' | 'test' | 'remove', form: HTMLFormElement | null = null) {
    if (!state || busy || retrying || (action === 'save' && !changed) || (form && !validation.validateForm(form))) return;
    const setActionError = action === 'remove' ? setRemoveError : setError;
    setActionError('');
    setBusy(action);
    try {
      const response = await admin.request('/api/admin/gemini', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: action === 'remove' ? state.model : model,
          key: action === 'remove' ? undefined : key, test: action === 'test', remove: action === 'remove', revision: state.revision }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) refresh();
        throw new Error(result.error);
      }
      if (action !== 'test') {
        acceptSettings(result);
        setKey('');
        validation.reset();
        setConfirmRemove(false);
      }
      showToast(action === 'test' ? 'Gemini connection verified.' : action === 'remove' ? 'Saved key removed.' : 'Gemini settings saved.');
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : 'Could not update Gemini settings.');
    } finally { setBusy(null); }
  }

  async function updateCatalog(edit: ModelEdit) {
    if (!state || busy || retrying) return;
    setBusy('catalog');
    try {
      const response = await admin.request('/api/admin/gemini', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...edit, revision: state.revision }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) refresh();
        throw new Error(result.error);
      }
      acceptSettings(result);
      showToast(edit.action === 'add' ? 'Model added.' : edit.action === 'rename' ? 'Model renamed.' : 'Model removed.');
    } finally { setBusy(null); }
  }

  return <WorkspacePage title="Settings">
    <div className="desk-settings-grid">
      <section className="workspace-page-section workspace-card">
        <header>
          <h2 ref={geminiHeading} tabIndex={-1}>Gemini</h2>
          <p>Choose the default chat model for Uni Desk.</p>
        </header>
        {state && <form className="workspace-form" onSubmit={(event) => { event.preventDefault(); void update('save', event.currentTarget); }} noValidate>
          {state.keySource !== 'environment' && <p><strong>{state.keySource === 'admin' ? 'Saved key active' : 'No key configured'}</strong></p>}
          {state.canSaveKey && <div className="form-field">
            <label className="desk-model-picker">{state.keySource === 'admin' ? 'Replacement API key' : 'Gemini API key'}
              <input className="desk-key-field" type="password" autoComplete="off" spellCheck={false} value={key}
                placeholder="Paste Gemini API key" {...validation.fieldProps('key', setKey)} />
            </label>
            <FieldError {...validation.fieldError('key')} />
          </div>}
          <ModelPicker label="Default model" models={models} value={model} onChange={setModel} disabled={busy !== null || !models.length} />
          {error && <p role="alert" className="workspace-error">{error}</p>}
          <div className="workspace-actions">
            <PendingButton type="submit" className="desk-primary" disabled={busy !== null || retrying || !changed}
              pending={busy === 'save'} pendingLabel="Saving…">Save changes</PendingButton>
            <PendingButton className="workspace-button" disabled={busy !== null || retrying || !models.length || (!hasNewKey && state.keySource === 'none')}
              pending={busy === 'test'} pendingLabel="Testing…" onClick={event => update('test', event.currentTarget.form)}>Test connection</PendingButton>
            {state.keySource === 'admin' && <button type="button" className="staff-button" aria-haspopup="dialog"
              disabled={busy !== null || retrying} onClick={() => { setRemoveError(''); setConfirmRemove(true); }}>Remove saved key</button>}
          </div>
        </form>}
        {state && models.length > 0 && <GeminiModelCatalog catalog={state} disabled={busy !== null || retrying}
          pending={busy === 'catalog'} onUpdate={updateCatalog} />}
        {confirmRemove && <ConfirmationDialog title="Remove the saved Gemini key?"
          description="AI replies will need an environment key after removal."
          confirmLabel="Remove saved key" pendingLabel="Removing…" pending={busy === 'remove'} error={removeError} fallbackFocus={geminiHeading}
          onCancel={() => setConfirmRemove(false)} onConfirm={() => update('remove')} />}
        {!state && !loadError && <RouteLoading>Loading Gemini settings…</RouteLoading>}
        {loadError && <WorkspaceRetryFeedback message="Could not load Gemini settings." retrying={retrying}
          disabled={busy !== null} onRetry={refresh} />}
      </section>
      <AccountSecurity />
    </div>
  </WorkspacePage>;
}
