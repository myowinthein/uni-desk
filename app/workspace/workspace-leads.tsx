'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PendingButton } from '@/app/components/PendingButton';
import { useToast } from '@/app/components/ToastProvider';
import { downloadCsv } from '@/lib/csv-export';
import { PRIMARY_STUDENT_ID, type WorkspaceEvent, type WorkspaceRoster, type WorkspaceStudent } from '@/lib/workspace/contracts';
import { workspaceApi, type WorkspaceRequestScope } from './client-api';
import { WorkspacePage } from './workspace-page';
import { WorkspaceStudentForm } from './workspace-student-profile';

export function WorkspaceLeads({ students, studentLimit, scope, readOnly, onChange, onReload }: {
  students: WorkspaceStudent[]; studentLimit: number; scope: WorkspaceRequestScope;
  readOnly: boolean; onChange: (change: WorkspaceEvent) => void; onReload: () => Promise<void>;
}) {
  const showToast = useToast();
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const visible = students.filter(({ name, program }) => [name, program].some((value) => value.toLowerCase().includes(query)));
  const [editing, setEditing] = useState<WorkspaceStudent | 'new'>();
  const [removeId, setRemoveId] = useState<string>();
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const removeLock = useRef(false);
  const cancelRemoval = useRef<HTMLButtonElement>(null);
  const editTrigger = useRef<HTMLButtonElement | null>(null);
  const sectionHeading = useRef<HTMLHeadingElement>(null);
  const atLimit = students.length >= studentLimit;
  const confirmingId = students.some(({ id }) => id === removeId) ? removeId : undefined;
  const removalInProgress = removing || Boolean(confirmingId);

  const closeEditor = useCallback(() => {
    setEditing(undefined);
    if (editTrigger.current?.isConnected && !editTrigger.current.disabled) editTrigger.current.focus();
    else sectionHeading.current?.focus();
  }, []);

  useEffect(() => {
    if (confirmingId && !readOnly) cancelRemoval.current?.focus();
  }, [confirmingId, readOnly]);

  function dismissRemoval() {
    setRemoveId(undefined);
    sectionHeading.current?.focus();
  }

  async function removeStudent(student: WorkspaceStudent) {
    if (removeLock.current) return;
    removeLock.current = true;
    setRemoving(true);
    setRemoveError('');
    try {
      const latest = await workspaceApi<{ removedStudentId: string }>(`/students?student=${encodeURIComponent(student.id)}&response=staff`, {
        ...scope, method: 'DELETE',
      });
      onChange({ kind: 'roster', removedStudentId: latest.removedStudentId });
      showToast('Student removed.');
    } catch (failure) {
      // A response can fail after deletion. Reconcile the list before allowing a retry.
      const latest = await workspaceApi<WorkspaceRoster>('/staff-view?resource=panel&view=students', scope).catch(() => null);
      if (latest && !latest.students.some(({ id }) => id === student.id)) {
        onChange({ kind: 'roster', removedStudentId: student.id });
      } else await onReload().catch(() => {});
      if (latest && !latest.students.some(({ id }) => id === student.id)) showToast('Student removed.');
      else setRemoveError(failure instanceof Error ? failure.message : 'Could not confirm student removal.');
    } finally {
      removeLock.current = false;
      setRemoving(false);
      dismissRemoval();
    }
  }

  return (
    <WorkspacePage title="Students" action={
      <div className="workspace-actions">
        <button type="button" className="workspace-button" disabled={!visible.length}
          onClick={() => downloadCsv('uni-desk-students.csv', [['Name', 'Program'], ...visible.map(({ name, program }) => [name, program])])}>
          Export CSV
        </button>
        {!readOnly && studentLimit > 1 && <button type="button" className="desk-primary" disabled={atLimit || removalInProgress}
          onClick={event => { editTrigger.current = event.currentTarget; setEditing('new'); }}>Add student</button>}
      </div>
    }>
      {editing && !readOnly && <section className="workspace-page-section workspace-card" aria-labelledby="workspace-student-editor">
        <header>
          <h2 id="workspace-student-editor">{editing === 'new' ? 'New student' : 'Edit student'}</h2>
          <p>Use fictional details.</p>
        </header>
        <WorkspaceStudentForm key={editing === 'new' ? editing : editing.id} student={editing === 'new' ? undefined : editing}
          submitLabel={editing === 'new' ? 'Create student' : 'Save changes'} onCancel={closeEditor} onSave={async (details) => {
            const creating = editing === 'new';
            const next = await workspaceApi<{ student: WorkspaceStudent }>('/students', {
              ...scope, method: creating ? 'POST' : 'PUT',
              body: { ...details, response: 'staff', ...(!creating && { studentId: editing.id }) },
            });
            onChange({ kind: 'roster', student: next.student });
            closeEditor();
            if (creating && students.length + 1 >= studentLimit) sectionHeading.current?.focus();
            showToast(creating ? 'Student added.' : 'Student updated.');
          }} />
      </section>}
      <section className="workspace-page-section workspace-card" aria-labelledby="workspace-student-records">
        <div className="workspace-heading-row">
          <h2 id="workspace-student-records" ref={sectionHeading} tabIndex={-1}>Student records</h2>
          {studentLimit > 1 && <span className="workspace-muted">{students.length} of {studentLimit} students</span>}
        </div>
        <label className="desk-model-picker">Search students
          <input type="search" value={search} disabled={removing} onChange={(event) => {
            setRemoveId(undefined);
            setSearch(event.target.value);
          }} />
        </label>
        {removeError && <p className="workspace-error" role="alert">{removeError}</p>}
        {visible.length ? <div className="workspace-table" role="region" aria-label="Students" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Name</th><th scope="col">Program</th>
              {!readOnly && <th scope="col"><span className="sr-only">Actions</span></th>}
            </tr></thead>
            <tbody>{visible.map(student => <tr key={student.id}>
              <th scope="row">{student.name}</th><td>{student.program}</td>
              {!readOnly && <td>
                {confirmingId === student.id ? <>
                  <p id={`remove-student-${student.id}`} className="workspace-student-removal-note">
                    Permanently removes this student’s profile and chats.
                  </p>
                  <div className="workspace-actions">
                    <button ref={cancelRemoval} type="button" className="workspace-button" disabled={removing}
                      onClick={dismissRemoval}>Cancel</button>
                    <PendingButton className="workspace-button workspace-danger" pending={removing} pendingLabel="Removing…"
                      aria-describedby={`remove-student-${student.id}`} onClick={() => void removeStudent(student)}>Confirm removal</PendingButton>
                  </div>
                </> : <div className="workspace-actions">
                  <button className="workspace-button" type="button" aria-label={`Edit ${student.name}`} disabled={removalInProgress}
                    onClick={event => { editTrigger.current = event.currentTarget; setEditing(student); }}>Edit</button>
                  {student.id !== PRIMARY_STUDENT_ID && <button className="workspace-button" type="button"
                    aria-label={`Remove ${student.name}`} disabled={Boolean(editing) || removalInProgress}
                    onClick={() => { setRemoveError(''); setRemoveId(student.id); }}>Remove</button>}
                </div>}
              </td>}
            </tr>)}</tbody>
          </table>
        </div> : <p>No students match your search.</p>}
      </section>
    </WorkspacePage>
  );
}
