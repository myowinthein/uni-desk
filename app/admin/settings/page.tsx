'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { FieldError } from '@/app/components/FieldError';
import { ModelPicker } from '@/app/components/ModelPicker';
import { PendingButton } from '@/app/components/PendingButton';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { DEFAULT_MODEL, type ModelId } from '@/app/chat/constants';
import { WorkspacePage } from '@/app/workspace/workspace-page';
import { geminiKeyError } from '@/lib/gemini-key-format';
import { AccountSecurity } from './account-security';

type Gemini = { model: ModelId; keySource: 'admin' | 'environment' | 'none'; canSaveKey: boolean };

export default function AdminSettingsPage() {
  const showToast = useToast();
  const [state, setState] = useState<Gemini>();
  const [model, setModel] = useState<ModelId>(DEFAULT_MODEL);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'test' | 'save' | 'remove' | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const validation = useFieldValidation({ key: geminiKeyError(key) });

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    fetch('/api/admin/gemini', { signal: controller.signal, cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json() as Gemini;
        setState(data);
        setModel(data.model);
      })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load Gemini settings.'); });
    return () => controller.abort();
  }, [attempt]);

  async function update(action: 'save' | 'test' | 'remove', form: HTMLFormElement | null = null) {
    setError('');
    if (busy || (form && !validation.validateForm(form))) return;
    setBusy(action);
    try {
      const response = await fetch('/api/admin/gemini', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, key: action === 'remove' ? undefined : key, test: action === 'test', remove: action === 'remove' }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (action !== 'test') {
        setState(result);
        setKey('');
        validation.reset();
        setConfirmRemove(false);
      }
      showToast(action === 'test' ? 'Gemini connection verified.' : action === 'remove' ? 'Saved key removed.' : 'Gemini settings saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not update Gemini settings.');
    } finally { setBusy(null); }
  }

  return <WorkspacePage title="Settings">
    <div className="desk-settings-grid">
      <section className="workspace-page-section workspace-card">
        <header>
          <h2>Gemini</h2>
          <p>Uni Desk uses this connection for public and workspace chats. The platform model is also the fallback for other preferences.</p>
        </header>
        {state && <form className="workspace-form" onSubmit={(event) => { event.preventDefault(); void update('save', event.currentTarget); }} noValidate>
          <p><strong>{state.keySource === 'admin' ? 'Saved key active' : state.keySource === 'environment' ? 'Environment key active' : 'No key configured'}</strong></p>
          {state.canSaveKey ? <div className="form-field">
            <label className="desk-model-picker">{state.keySource === 'admin' ? 'Replacement API key' : 'Gemini API key'}
              <input className="desk-key-field" type="password" autoComplete="off" spellCheck={false} value={key}
                placeholder="Paste Gemini API key" {...validation.fieldProps('key', setKey)} />
            </label>
            <FieldError {...validation.fieldError('key')} />
          </div> : <p>Configure <code>GEMINI_SETTINGS_SECRET</code> to save a key here.</p>}
          <ModelPicker label="Default model" value={model} onChange={(value) => { if (value) setModel(value); }} disabled={busy !== null} />
          {error && <p role="alert" className="workspace-error">{error}</p>}
          <div className="workspace-actions">
            <PendingButton type="submit" className="desk-primary" disabled={busy !== null || (!key && model === state.model)}
              pending={busy === 'save'} pendingLabel="Saving…">Save settings</PendingButton>
            <PendingButton className="staff-button" disabled={busy !== null || (!key && state.keySource === 'none')}
              pending={busy === 'test'} pendingLabel="Testing…" onClick={event => update('test', event.currentTarget.form)}>Test connection</PendingButton>
            {state.keySource === 'admin' && !confirmRemove && <button type="button" className="staff-button"
              disabled={busy !== null} onClick={() => setConfirmRemove(true)}>Remove saved key</button>}
          </div>
          {confirmRemove && <div className="workspace-actions">
            <button type="button" className="staff-button" disabled={busy !== null} onClick={() => setConfirmRemove(false)}>Keep key</button>
            <PendingButton className="staff-button staff-danger" disabled={busy !== null} pending={busy === 'remove'}
              pendingLabel="Removing…" onClick={() => update('remove')}>Confirm key removal</PendingButton>
          </div>}
        </form>}
        {!state && !error && <p role="status">Loading Gemini settings…</p>}
        {error && !state && <p role="alert" className="workspace-error">{error}{' '}<button type="button" className="staff-button" onClick={() => setAttempt((n) => n + 1)}>Retry</button></p>}
        <Link href="/developers#answer-pipeline">How Gemini answers work</Link>
      </section>
      <AccountSecurity />
    </div>
  </WorkspacePage>;
}
