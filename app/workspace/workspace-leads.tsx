'use client';

import { leadsToCSV } from '@/lib/leads-csv';

const sampleLead = {
  guestId: 'workspace-sample', name: 'Jamie Chen', email: 'jamie@example.test', phone: '',
  country: 'Malaysia', educationLevel: 'Secondary school', programOfInterest: 'Computer Science',
  intendedIntake: 'September 2027', submittedAt: '2027-01-15T00:00:00Z',
};

export function WorkspaceLeads() {
  function exportSample() {
    const url = URL.createObjectURL(new Blob([leadsToCSV([sampleLead])], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'uni-desk-sample-lead.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="workspace-card">
      <div className="workspace-heading-row">
        <h2>Sample lead</h2>
        <button type="button" className="workspace-button" onClick={exportSample}>Download CSV</button>
      </div>
      <p>This fictional lead shows the admissions details staff can review.</p>
      <dl className="workspace-lead">
        <div><dt>Name</dt><dd>{sampleLead.name}</dd></div>
        <div><dt>Email</dt><dd>{sampleLead.email}</dd></div>
        <div><dt>Country</dt><dd>{sampleLead.country}</dd></div>
        <div><dt>Education</dt><dd>{sampleLead.educationLevel}</dd></div>
        <div><dt>Program</dt><dd>{sampleLead.programOfInterest}</dd></div>
        <div><dt>Intake</dt><dd>{sampleLead.intendedIntake}</dd></div>
      </dl>
    </section>
  );
}
