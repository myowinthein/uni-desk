'use client';

import { useEffect, useRef, useState } from 'react';
import { PendingButton } from '@/app/components/PendingButton';
import { useToast } from '@/app/components/ToastProvider';
import type { WorkspaceData, WorkspaceStudent } from '@/lib/workspace/contracts';
import { workspaceApi } from './client-api';

type StudentDetails = { studentName: string; program: string };

export function WorkspaceStudentForm({ student, onSave, onCancel, submitLabel }: {
  student?: WorkspaceStudent; onSave: (details: StudentDetails) => Promise<void>;
  onCancel?: () => void; submitLabel: string;
}) {
  const [name, setName] = useState(student?.name ?? '');
  const [program, setProgram] = useState(student?.program ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const nameInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (onCancel) nameInput.current?.focus();
  }, [onCancel]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSave({ studentName: name, program });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save this student.');
    } finally {
      setBusy(false);
    }
  }

  return <form className="workspace-form workspace-profile-form" onSubmit={save}>
    <label>Display name<input ref={nameInput} required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
    <label>Program of interest (optional)<input maxLength={120} value={program} onChange={(event) => setProgram(event.target.value)} /></label>
    {error && <p className="workspace-error" role="alert">{error}</p>}
    <div className="workspace-actions">
      <PendingButton type="submit" className="desk-primary" pending={busy} pendingLabel="Saving…">{submitLabel}</PendingButton>
      {onCancel && <button className="workspace-button" type="button" disabled={busy} onClick={onCancel}>Cancel</button>}
    </div>
  </form>;
}

export function WorkspaceStudentProfile({ student, onSave }: {
  student: WorkspaceStudent; onSave: (data: WorkspaceData) => void;
}) {
  const showToast = useToast();

  return <section className="workspace-page-section workspace-card">
    <header>
      <h2>Profile details</h2>
      <p>Use fictional details. Workspace staff can see this profile.</p>
    </header>
    <WorkspaceStudentForm key={student.id} student={student} submitLabel="Save profile" onSave={async (details) => {
      const data = await workspaceApi<WorkspaceData>('/profile', { method: 'PUT', body: { ...details, studentId: student.id } });
      onSave(data);
      showToast('Profile saved.');
    }} />
  </section>;
}
