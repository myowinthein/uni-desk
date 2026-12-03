'use client';

import { useState } from 'react';
import { FieldError } from '@/app/components/FieldError';
import { PendingButton } from '@/app/components/PendingButton';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { profileNameError } from '@/lib/profile-fields';
import { workspaceApi } from './client-api';
import type { WorkspaceData } from '@/lib/workspace/contracts';

export function WorkspaceProfile({ profile, onSave }: {
  profile: WorkspaceData['profile']; onSave: (data: WorkspaceData) => void;
}) {
  const showToast = useToast();
  const [name, setName] = useState(profile.displayName ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const validation = useFieldValidation({ name: profileNameError(name, 'Enter an organization name.') });

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (saving || !validation.validateForm(event.currentTarget)) return;
    setSaving(true);
    try {
      const data = await workspaceApi<WorkspaceData>('/profile', { method: 'PUT', body: { displayName: name } });
      onSave(data);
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
        <PendingButton type="submit" className="desk-primary" pending={saving} pendingLabel="Saving…">
          {profile.displayName ? 'Save profile' : 'Open Education Workspace'}
        </PendingButton>
        {error && <p className="workspace-error" role="alert">{error}</p>}
      </form>
    </section>
  );
}
