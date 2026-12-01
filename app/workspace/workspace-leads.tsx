'use client';

import { useState } from 'react';
import { downloadCsv } from '@/lib/csv-export';

import type { WorkspaceStudent } from '@/lib/workspace/contracts';

export function WorkspaceLeads({ student }: { student: WorkspaceStudent }) {
  const [search, setSearch] = useState('');
  const students = [student].filter((student) =>
    Object.values(student).some((value) => value.toLowerCase().includes(search.trim().toLowerCase())));
  return (
    <section className="workspace-card">
      <div className="workspace-heading-row">
        <h2>Students</h2>
        <button type="button" className="workspace-button" disabled={!students.length}
          onClick={() => downloadCsv('uni-desk-students.csv', [['Name', 'Program'], ...students.map(({ name, program }) => [name, program])])}>
          Export CSV
        </button>
      </div>
      <p>The student profile for this demo workspace.</p>
      <label className="desk-model-picker">Search students
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </label>
      {students.length ? <div className="workspace-table" role="region" aria-label="Students" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Name</th><th scope="col">Program</th></tr></thead>
          <tbody>{students.map(({ name, program }) => <tr key={name}><th scope="row">{name}</th><td>{program}</td></tr>)}</tbody>
        </table>
      </div> : <p>No students match your search.</p>}
    </section>
  );
}
