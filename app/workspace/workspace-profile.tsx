'use client';

import { useState } from 'react';
import { FieldError } from '@/app/components/FieldError';
import { PendingButton } from '@/app/components/PendingButton';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { profileNameError } from '@/lib/profile-fields';
import { workspaceApi } from './client-api';

export function WorkspaceProfile({ displayName, workspaceKey, onSave }: {
  displayName: string | null; workspaceKey: string; onSave: (displayName: string) => void;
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
    if (saving || unchanged || !validation.validateForm(event.currentTarget)) return;
    setSaving(true);
    try {
      const data = await workspaceApi<{ displayName: string }>('/profile', { workspaceKey, method: 'PUT', body: { displayName: name, response: 'staff' } });
      onSave(data.displayName);
      showToast('Organization profile saved.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="workspace-page-section workspace-card">
      <header>
        <h2>Organization profile</h2>
        <p>Use a fictional name for the education organization that runs this workspace.</p>
      </header>
      <form className="workspace-form workspace-profile-form" onSubmit={save} noValidate>
        <div className="form-field">
          <label>Organization name
            <input required autoComplete="organization" value={name} {...validation.fieldProps('name', setName)} />
          </label>
          <FieldError {...validation.fieldError('name')} />
        </div>
        <PendingButton type="submit" className="desk-primary" disabled={unchanged} pending={saving} pendingLabel="Saving…">
          {displayName ? 'Save profile' : 'Open Education Workspace'}
        </PendingButton>
        {error && <p className="workspace-error" role="alert">{error}</p>}
      </form>
    </section>
  );
}
