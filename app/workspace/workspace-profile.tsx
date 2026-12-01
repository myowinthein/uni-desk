'use client';

import { useId, useState } from 'react';
import { PendingButton } from '@/app/components/PendingButton';
import { workspaceApi } from './client-api';
import type { WorkspaceData } from '@/lib/workspace/contracts';

export function WorkspaceProfile({ profile, onSave }: {
  profile: WorkspaceData['profile']; onSave: (data: WorkspaceData) => void;
}) {
  const [name, setName] = useState(profile.displayName ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const nameId = useId();

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setStatus('');
    try {
      const data = await workspaceApi<WorkspaceData>('/profile', { method: 'PUT', body: { displayName: name } });
      onSave(data);
      setStatus('Profile saved.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="workspace-card">
      <h2>{profile.displayName ? 'Profile' : 'Set up your school workspace'}</h2>
      <p>Use a fictional name for your demo school.</p>
      <form className="workspace-form workspace-profile-form" onSubmit={save}>
        <label htmlFor={nameId}>
          Display name
          <input id={nameId} required maxLength={80} autoComplete="nickname"
            value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <PendingButton type="submit" className="desk-primary" pending={saving} pendingLabel="Saving…">
          {profile.displayName ? 'Save profile' : 'Open School Workspace'}
        </PendingButton>
        {error && <p className="workspace-error" role="alert">{error}</p>}
        <p role="status">{status}</p>
      </form>
    </section>
  );
}
