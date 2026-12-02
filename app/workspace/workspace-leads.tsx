'use client';

import { useCallback, useRef, useState } from 'react';
import { useToast } from '@/app/components/ToastProvider';
import { downloadCsv } from '@/lib/csv-export';
import type { WorkspaceData, WorkspaceStudent } from '@/lib/workspace/contracts';
import { workspaceApi } from './client-api';
import { WorkspacePage } from './workspace-page';
import { WorkspaceStudentForm } from './workspace-student-profile';

export function WorkspaceLeads({ students, studentLimit, workspaceId, assistToken, readOnly, onSave }: {
  students: WorkspaceStudent[]; studentLimit: number; workspaceId?: string; assistToken?: string;
  readOnly: boolean; onSave: (data: WorkspaceData) => void;
}) {
  const showToast = useToast();
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const visible = students.filter(({ name, program }) => [name, program].some((value) => value.toLowerCase().includes(query)));
  const [editing, setEditing] = useState<WorkspaceStudent | 'new'>();
  const editTrigger = useRef<HTMLButtonElement | null>(null);
  const sectionHeading = useRef<HTMLHeadingElement>(null);
  const atLimit = students.length >= studentLimit;

  const closeEditor = useCallback(() => {
    setEditing(undefined);
    if (editTrigger.current?.isConnected && !editTrigger.current.disabled) editTrigger.current.focus();
    else sectionHeading.current?.focus();
  }, []);

  return (
    <WorkspacePage title="Students" description="Manage the fictional students in this workspace." action={
      <div className="workspace-actions">
        <button type="button" className="workspace-button" disabled={!visible.length}
          onClick={() => downloadCsv('uni-desk-students.csv', [['Name', 'Program'], ...visible.map(({ name, program }) => [name, program])])}>
          Export CSV
        </button>
        {!readOnly && studentLimit > 1 && <button type="button" className="desk-primary" disabled={atLimit}
          onClick={event => { editTrigger.current = event.currentTarget; setEditing('new'); }}>Add student</button>}
      </div>
    }>
      {editing && !readOnly && <section className="workspace-page-section workspace-card" aria-labelledby="workspace-student-editor">
        <h2 id="workspace-student-editor">{editing === 'new' ? 'New student' : 'Edit student'}</h2>
        <WorkspaceStudentForm key={editing === 'new' ? editing : editing.id} student={editing === 'new' ? undefined : editing}
          submitLabel={editing === 'new' ? 'Create student' : 'Save changes'} onCancel={closeEditor} onSave={async (details) => {
            const creating = editing === 'new';
            const next = await workspaceApi<WorkspaceData>('/students', {
              workspaceId, assistToken, method: creating ? 'POST' : 'PUT',
              body: creating ? details : { ...details, studentId: editing.id },
            });
            onSave(next);
            closeEditor();
            if (creating && next.students.length >= next.studentLimit) sectionHeading.current?.focus();
            showToast(creating ? 'Student added.' : 'Student updated.');
          }} />
      </section>}
      <section className="workspace-page-section workspace-card" aria-labelledby="workspace-student-records">
        <div className="workspace-heading-row">
          <h2 id="workspace-student-records" ref={sectionHeading} tabIndex={-1}>Student records</h2>
          {studentLimit > 1 && <span className="workspace-muted">{students.length} of {studentLimit} students</span>}
        </div>
        <label className="desk-model-picker">Search students
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        {visible.length ? <div className="workspace-table" role="region" aria-label="Students" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Name</th><th scope="col">Program</th>
              {!readOnly && <th scope="col"><span className="sr-only">Actions</span></th>}
            </tr></thead>
            <tbody>{visible.map(student => <tr key={student.id}>
              <th scope="row">{student.name}</th><td>{student.program}</td>
              {!readOnly && <td><button className="workspace-button" type="button" aria-label={`Edit ${student.name}`}
                onClick={event => { editTrigger.current = event.currentTarget; setEditing(student); }}>Edit</button></td>}
            </tr>)}</tbody>
          </table>
        </div> : <p>No students match your search.</p>}
      </section>
    </WorkspacePage>
  );
}
