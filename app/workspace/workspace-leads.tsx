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
  const saveLock = useRef(false);
  const removalDialog = useRef<HTMLDialogElement>(null);
  const cancelRemoval = useRef<HTMLButtonElement>(null);
  const removeTrigger = useRef<HTMLButtonElement | null>(null);
  const editor = useRef<HTMLDialogElement>(null);
  const editTrigger = useRef<HTMLButtonElement | null>(null);
  const sectionHeading = useRef<HTMLHeadingElement>(null);
  const atLimit = students.length >= studentLimit;
  const removalStudent = students.find(({ id }) => id === removeId);

  const closeEditor = useCallback(() => {
    setEditing(undefined);
    if (editTrigger.current?.isConnected && !editTrigger.current.disabled) editTrigger.current.focus();
    else sectionHeading.current?.focus();
  }, []);

  const dismissEditor = useCallback(() => editor.current?.close(), []);

  useEffect(() => {
    if (!editing) return;
    if (readOnly) closeEditor();
    else if (editor.current && !editor.current.open) editor.current.showModal();
  }, [closeEditor, editing, readOnly]);

  const dismissRemoval = useCallback(() => {
    removalDialog.current?.close();
    setRemoveId(undefined);
    setRemoveError('');
    const trigger = removeTrigger.current;
    removeTrigger.current = null;
    if (trigger?.isConnected && !trigger.disabled) trigger.focus();
    else sectionHeading.current?.focus();
  }, []);

  useEffect(() => {
    if (!removeId) return;
    if (readOnly || (!removalStudent && !removing)) {
      dismissRemoval();
    } else if (removalDialog.current && !removalDialog.current.open) {
      removalDialog.current.showModal();
      cancelRemoval.current?.focus();
    }
  }, [dismissRemoval, readOnly, removeId, removalStudent, removing]);

  async function removeStudent(student: WorkspaceStudent) {
    if (readOnly || removeLock.current) return;
    removeLock.current = true;
    setRemoving(true);
    setRemoveError('');
    let removedStudentId: string | undefined;
    try {
      const latest = await workspaceApi<{ removedStudentId: string }>(`/students?student=${encodeURIComponent(student.id)}&response=staff`, {
        ...scope, method: 'DELETE',
      });
      removedStudentId = latest.removedStudentId;
    } catch (failure) {
      // A response can fail after deletion. Reconcile the list before allowing a retry.
      const latest = await workspaceApi<WorkspaceRoster>('/staff-view?resource=panel&view=students', scope).catch(() => null);
      if (latest && !latest.students.some(({ id }) => id === student.id)) {
        removedStudentId = student.id;
      } else {
        await onReload().catch(() => {});
        setRemoveError(failure instanceof Error ? failure.message : 'Could not confirm student removal.');
      }
    } finally {
      removeLock.current = false;
      setRemoving(false);
    }
    if (removedStudentId) {
      onChange({ kind: 'roster', removedStudentId });
      showToast('Student removed.');
      removeTrigger.current = null;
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
        {!readOnly && studentLimit > 1 && <button type="button" className="desk-primary" aria-haspopup="dialog" disabled={atLimit || removing}
          onClick={event => { editTrigger.current = event.currentTarget; setEditing('new'); }}>Add student</button>}
      </div>
    }>
      {editing && !readOnly && <dialog ref={editor} className="workspace-dialog workspace-student-dialog"
        aria-labelledby="workspace-student-editor"
        onCancel={event => { if (saveLock.current) event.preventDefault(); }} onClose={closeEditor}>
        <header>
          <h2 id="workspace-student-editor">{editing === 'new' ? 'New student' : 'Edit student'}</h2>
        </header>
        <WorkspaceStudentForm key={editing === 'new' ? editing : editing.id} student={editing === 'new' ? undefined : editing}
          onCancel={dismissEditor} onSave={async (details) => {
            const creating = editing === 'new';
            saveLock.current = true;
            try {
              const next = await workspaceApi<{ student: WorkspaceStudent }>('/students', {
                ...scope, method: creating ? 'POST' : 'PUT',
                body: { ...details, response: 'staff', ...(!creating && { studentId: editing.id }) },
              });
              onChange({ kind: 'roster', student: next.student });
              if (creating && students.length + 1 >= studentLimit) editTrigger.current = null;
              dismissEditor();
              showToast(creating ? 'Student added.' : 'Student updated.');
            } finally { saveLock.current = false; }
          }} />
      </dialog>}
      {removeId && !readOnly && <dialog ref={removalDialog} className="workspace-dialog workspace-confirm-dialog"
        aria-labelledby="workspace-remove-student-title" aria-describedby="workspace-remove-student-description"
        onCancel={event => {
          event.preventDefault();
          if (!removeLock.current) dismissRemoval();
        }}>
        <h2 id="workspace-remove-student-title">{removalStudent ? `Remove ${removalStudent.name}?` : 'Remove student?'}</h2>
        <p id="workspace-remove-student-description" className="workspace-confirm-description">This permanently deletes the student’s profile and chats.</p>
        {removeError && <p className="workspace-error" role="alert">{removeError}</p>}
        <div className="workspace-actions">
          <button ref={cancelRemoval} type="button" className="workspace-button" disabled={removing} onClick={dismissRemoval}>Cancel</button>
          <PendingButton className="workspace-button workspace-danger" disabled={!removalStudent} pending={removing}
            pendingLabel="Removing…" onClick={() => { if (removalStudent) void removeStudent(removalStudent); }}>Remove student</PendingButton>
        </div>
      </dialog>}
      <section className="workspace-page-section workspace-card" aria-labelledby="workspace-student-records">
        <header>
          <div className="workspace-heading-row">
            <h2 id="workspace-student-records" ref={sectionHeading} tabIndex={-1}>Student records</h2>
            {studentLimit > 1 && <span className="workspace-muted">{students.length} of {studentLimit} students</span>}
          </div>
          <p>These profiles are available in the workspace’s Student View.</p>
        </header>
        <label className="desk-model-picker">Search students
          <input type="search" value={search} disabled={removing} onChange={event => setSearch(event.target.value)} />
        </label>
        {visible.length ? <div className="workspace-table" role="region" aria-label="Students" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Name</th><th scope="col">Program</th>
              {!readOnly && <th scope="col"><span className="sr-only">Actions</span></th>}
            </tr></thead>
            <tbody>{visible.map(student => <tr key={student.id}>
              <th scope="row">{student.name}</th>
              <td>{student.program.trim() || <span className="workspace-muted">
                <span aria-hidden="true">—</span><span className="sr-only">No program listed</span>
              </span>}</td>
              {!readOnly && <td>
                <div className="workspace-actions">
                  <button className="workspace-button" type="button" aria-label={`Edit ${student.name}`} aria-haspopup="dialog" disabled={removing}
                    onClick={event => { editTrigger.current = event.currentTarget; setEditing(student); }}>Edit</button>
                  {student.id !== PRIMARY_STUDENT_ID && <button className="workspace-button" type="button"
                    aria-label={`Remove ${student.name}`} aria-haspopup="dialog" disabled={Boolean(editing) || removing}
                    onClick={event => { removeTrigger.current = event.currentTarget; setRemoveId(student.id); }}>Remove</button>}
                </div>
              </td>}
            </tr>)}</tbody>
          </table>
        </div> : <p>No students match your search.</p>}
      </section>
    </WorkspacePage>
  );
}
