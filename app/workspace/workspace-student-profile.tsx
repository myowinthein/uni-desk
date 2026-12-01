'use client';

import { useState } from 'react';
import { PendingButton } from '@/app/components/PendingButton';
import { useToast } from '@/app/components/ToastProvider';
import type { WorkspaceData, WorkspaceStudent } from '@/lib/workspace/contracts';
import { workspaceApi } from './client-api';

export function WorkspaceStudentProfile({ student, onSave }: {
  student: WorkspaceStudent;
  onSave: (data: WorkspaceData) => void;
}) {
  const showToast = useToast();
  const [name, setName] = useState(student.name);
  const [program, setProgram] = useState(student.program);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const data = await workspaceApi<WorkspaceData>('/profile', { method: 'PUT', body: { studentName: name, program } });
      onSave(data);
      showToast('Profile saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save your student profile.');
    } finally { setBusy(false); }
  }

  return <section className="workspace-card">
    <h1>Student profile</h1>
    <p>Use fictional details. Staff can review this profile in the workspace.</p>
    <form className="workspace-form workspace-profile-form" onSubmit={save}>
      <label>Display name<input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>Program of interest (optional)<input maxLength={120} value={program} onChange={(event) => setProgram(event.target.value)} /></label>
      <PendingButton type="submit" className="desk-primary" pending={busy} pendingLabel="Saving…">Save profile</PendingButton>
      {error && <p className="workspace-error" role="alert">{error}</p>}
    </form>
  </section>;
}
