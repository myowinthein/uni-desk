'use client';

import { useEffect, useRef, useState } from 'react';
import { FieldError } from '@/app/components/FieldError';
import { fieldExamples } from '@/app/components/field-examples';
import { PendingButton } from '@/app/components/PendingButton';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { profileNameError, profileProgramError } from '@/lib/profile-fields';
import type { WorkspaceStudent } from '@/lib/workspace/contracts';
import { workspaceApi } from './client-api';

type StudentDetails = { studentName: string; program: string };

export function WorkspaceStudentForm({ student, onSave, onCancel }: {
  student?: WorkspaceStudent; onSave: (details: StudentDetails) => Promise<void>;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(student?.name ?? '');
  const [program, setProgram] = useState(student?.program ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const previous = useRef({ name: student?.name ?? '', program: student?.program ?? '' });
  const nameInput = useRef<HTMLInputElement>(null);
  const validation = useFieldValidation({ name: profileNameError(name), program: profileProgramError(program) });
  const unchanged = student !== undefined
    && name.trim() === student.name.trim()
    && program.trim() === student.program.trim();

  useEffect(() => {
    const next = { name: student?.name ?? '', program: student?.program ?? '' };
    const old = previous.current;
    previous.current = next;
    setName(current => current === old.name ? next.name : current);
    setProgram(current => current === old.program ? next.program : current);
  }, [student?.name, student?.program]);

  useEffect(() => {
    if (onCancel) nameInput.current?.focus();
  }, [onCancel]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (busy || unchanged || !validation.validateForm(event.currentTarget)) return;
    setBusy(true);
    try {
      await onSave({ studentName: name, program });
      setName(current => current === name ? name.trim() : current);
      setProgram(current => current === program ? program.trim() : current);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save this student.');
    } finally {
      setBusy(false);
    }
  }

  return <form className="workspace-form workspace-profile-form" onSubmit={save} noValidate>
    <div className="form-field">
      <label>Display name
        <input ref={nameInput} required value={name} placeholder={fieldExamples.studentName} {...validation.fieldProps('name', setName)} />
      </label>
      <FieldError {...validation.fieldError('name')} />
    </div>
    <div className="form-field">
      <label>Program of interest (optional)
        <input value={program} placeholder={fieldExamples.program} {...validation.fieldProps('program', setProgram)} />
      </label>
      <FieldError {...validation.fieldError('program')} />
    </div>
    {error && <p className="workspace-error" role="alert">{error}</p>}
    <div className="workspace-actions">
      <PendingButton type="submit" className="desk-primary" disabled={unchanged} pending={busy}
        pendingLabel={student ? 'Saving…' : 'Creating…'}>{student ? 'Save changes' : 'Create student'}</PendingButton>
      {onCancel && <button className="workspace-button" type="button" disabled={busy} onClick={onCancel}>Cancel</button>}
    </div>
  </form>;
}

export function WorkspaceStudentProfile({ student, onSave, studentWorkspaceKey }: {
  student: WorkspaceStudent; onSave: (student: WorkspaceStudent) => void; studentWorkspaceKey?: string;
}) {
  const showToast = useToast();

  return <section className="workspace-page-section workspace-card">
    <header>
      <h2>Profile details</h2>
      <p>Use fictional details because staff can see your profile.</p>
    </header>
    <WorkspaceStudentForm key={student.id} student={student} onSave={async (details) => {
      const result = await workspaceApi<{ student: WorkspaceStudent; students?: WorkspaceStudent[] }>('/profile', {
        method: 'PUT', studentWorkspaceKey, body: { ...details, studentId: student.id, response: 'student' },
      });
      const saved = result.students?.find(({ id }) => id === student.id) ?? result.student;
      if (saved.id !== student.id) throw new Error('Could not confirm the saved profile.');
      onSave(saved);
      showToast('Profile saved.');
    }} />
  </section>;
}
