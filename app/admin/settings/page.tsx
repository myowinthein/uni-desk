'use client';

import { useEffect, useRef, useState } from 'react';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { FieldError } from '@/app/components/FieldError';
import { PendingButton } from '@/app/components/PendingButton';
import { RouteLoading } from '@/app/components/RouteLoading';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { WorkspaceRetryFeedback } from '@/app/workspace/workspace-feedback';
import { WorkspacePage } from '@/app/workspace/workspace-page';
import { geminiKeyError } from '@/lib/gemini-key-format';
import type { GeminiSettingsView } from '@/lib/gemini-settings';
import { AccountSecurity } from './account-security';
import { PlatformModelForm } from './platform-model-form';
import { adminReadAborted, useAdminData } from '../admin-data';

export default function AdminSettingsPage() {
  const showToast = useToast();
  const admin = useAdminData();
  const [state, setState] = useState(() => admin.get<GeminiSettingsView>('gemini'));
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'test' | 'save' | 'remove' | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const [error, setError] = useState('');
  const [connectionError, setConnectionError] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const geminiHeading = useRef<HTMLHeadingElement>(null);
  const keyForm = useRef<HTMLFormElement>(null);
  const validation = useFieldValidation({ key: geminiKeyError(key) });
  const hasNewKey = Boolean(key.trim());

  useEffect(() => {
    let disposed = false;
    void admin.read<GeminiSettingsView>('gemini', attempt ? 0 : 30_000, async signal => {
      const response = await admin.request('/api/admin/gemini', { signal });
      if (!response.ok) throw new Error();
      return response.json();
    }).then(data => {
      if (disposed) return;
      setState(data);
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

  async function update(action: 'save' | 'test' | 'remove', form: HTMLFormElement | null = null) {
    if (!state || busy || retrying || (action === 'save' && !hasNewKey) || (form && !validation.validateForm(form))) return;
    const setActionError = action === 'remove' ? setRemoveError : action === 'test' ? setConnectionError : setError;
    setActionError('');
    setBusy(action);
    try {
      const response = await admin.request('/api/admin/gemini', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: action === 'remove' ? undefined : key, test: action === 'test',
          remove: action === 'remove', revision: state.revision }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) refresh();
        throw new Error(result.error);
      }
      if (action !== 'test') {
        admin.set('gemini', result);
        setState(result);
        setKey('');
        setConnectionError('');
        validation.reset();
        setConfirmRemove(false);
      }
      showToast(action === 'test' ? 'Gemini connection verified.' : action === 'remove' ? 'Saved key removed.' : 'Gemini API key saved.');
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : 'Could not update Gemini settings.');
    } finally { setBusy(null); }
  }

  return <WorkspacePage title="Settings">
    <div className="desk-settings-grid">
      <section className="workspace-page-section workspace-card">
        <header>
          <h2 ref={geminiHeading} tabIndex={-1}>Gemini</h2>
          <p>Set the platform default model and manage the Gemini API key.</p>
        </header>
        {state && (state.canSaveKey || state.keySource !== 'environment') && <form ref={keyForm} className="workspace-form"
          onSubmit={(event) => { event.preventDefault(); void update('save', event.currentTarget); }} noValidate>
          {state.keySource !== 'environment' && <p><strong>{state.keySource === 'admin' ? 'Saved key active' : 'No key configured'}</strong></p>}
          {state.canSaveKey && <div className="form-field">
            <label className="desk-model-picker">{state.keySource === 'admin' ? 'Replacement API key' : 'Gemini API key'}
              <input className="desk-key-field" type="password" autoComplete="off" spellCheck={false} value={key}
                placeholder="Paste Gemini API key" {...validation.fieldProps('key', setKey)} />
            </label>
            <FieldError {...validation.fieldError('key')} />
          </div>}
          {error && <p role="alert" className="workspace-error">{error}</p>}
          {(state.canSaveKey || state.keySource === 'admin') && <div className="workspace-actions gemini-settings-actions">
            {state.canSaveKey && <PendingButton type="submit" className="desk-primary" disabled={busy !== null || retrying || !hasNewKey}
              pending={busy === 'save'} pendingLabel="Saving…">Save changes</PendingButton>}
            {state.keySource === 'admin' && <button type="button" className="staff-button" aria-haspopup="dialog"
              disabled={busy !== null || retrying} onClick={() => { setRemoveError(''); setConfirmRemove(true); }}>Remove saved key</button>}
          </div>}
        </form>}
        <PlatformModelForm connectionError={connectionError} testConnection={state &&
          <PendingButton className="workspace-button"
            disabled={busy !== null || retrying || (!hasNewKey && state.keySource === 'none')}
            pending={busy === 'test'} pendingLabel="Testing…" onClick={() => update('test', keyForm.current)}>
            Test connection
          </PendingButton>} />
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
