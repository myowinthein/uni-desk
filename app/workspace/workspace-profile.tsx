'use client';

import { useState, type ReactNode } from 'react';
import { FieldError } from '@/app/components/FieldError';
import { PendingButton } from '@/app/components/PendingButton';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { profileNameError } from '@/lib/profile-fields';
import { workspaceApi, type WorkspaceRequestScope } from './client-api';

export function WorkspaceProfileCard({ children }: { children: ReactNode }) {
  return <section className="workspace-page-section workspace-card">
    <header>
      <h2>Organization profile</h2>
      <p>Give your organization a fictional name.</p>
    </header>
    {children}
  </section>;
}

export function WorkspaceProfile({ displayName, scope, readOnly, onSave, loadError }: {
  displayName: string | null; scope: WorkspaceRequestScope; readOnly: boolean; onSave: (displayName: string) => void; loadError?: ReactNode;
}) {
  const showToast = useToast();
  const [name, setName] = useState(displayName ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const validation = useFieldValidation({ name: profileNameError(name, 'Enter an organization name.') });
  const unchanged = displayName !== null && name.trim() === displayName.trim();

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (readOnly || saving || unchanged || !validation.validateForm(event.currentTarget)) return;
    setSaving(true);
    try {
      const data = await workspaceApi<{ displayName: string }>('/profile', { ...scope, method: 'PUT', body: { displayName: name, response: 'staff' } });
      onSave(data.displayName);
      showToast('Organization profile saved.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Couldn’t save the organization profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <WorkspaceProfileCard>
      <form className="workspace-form workspace-profile-form" onSubmit={save} noValidate>
        <div className="form-field">
          <label>Organization name
            <input required autoComplete="organization" value={name} disabled={readOnly} placeholder="e.g. Brackenford Admissions"
              {...validation.fieldProps('name', setName)} />
          </label>
          <FieldError {...validation.fieldError('name')} />
        </div>
        {error && <p className="workspace-error" role="alert">{error}</p>}
        <PendingButton type="submit" className="desk-primary" disabled={readOnly || unchanged} pending={saving} pendingLabel="Saving…">
          Save changes
        </PendingButton>
      </form>
      {loadError}
    </WorkspaceProfileCard>
  );
}
