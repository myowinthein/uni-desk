'use client';

import { useState } from 'react';
import Link from 'next/link';
import { FieldError } from '@/app/components/FieldError';
import { fieldExamples } from '@/app/components/field-examples';
import { RouteLoading } from '@/app/components/RouteLoading';
import { PendingButton } from '@/app/components/PendingButton';
import { useFieldValidation } from '@/app/components/use-field-validation';
import { useToast } from '@/app/components/ToastProvider';
import { WorkspacePage } from '@/app/workspace/workspace-page';
import { profileNameError, profileProgramError } from '@/lib/profile-fields';
import type { LeadData } from '@/lib/types';
import { useUserArea } from '../UserAreaContext';

function GuestProfileForm({ guestId, profile, onSave }: { guestId: string; profile: LeadData | null; onSave: (lead: LeadData) => void }) {
  const showToast = useToast();
  const [name, setName] = useState(profile?.name ?? 'Jamie');
  const [program, setProgram] = useState(profile?.programOfInterest ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const validation = useFieldValidation({ name: profileNameError(name), program: profileProgramError(program) });
  const unchanged = profile !== null
    && name.trim() === profile.name.trim()
    && program.trim() === profile.programOfInterest.trim();

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (busy || unchanged || !validation.validateForm(event.currentTarget)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/guest/${guestId}/lead`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, programOfInterest: program }),
      });
      const payload = await response.json() as LeadData & { error?: string };
      if (!response.ok) throw new Error(payload.error);
      setName(current => current === name ? payload.name : current);
      setProgram(current => current === program ? payload.programOfInterest : current);
      onSave(payload);
      showToast('Profile saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save your profile.');
    } finally { setBusy(false); }
  }

  return <WorkspacePage title="Your profile" narrow>
    <section className="workspace-page-section workspace-card">
      <header>
        <h2>Profile details</h2>
        <p>Use a sample name. Staff can see these details alongside your public chats.</p>
      </header>
      <form className="workspace-form workspace-profile-form" onSubmit={save} noValidate>
        <div className="form-field">
          <label>Display name
            <input required value={name} placeholder={fieldExamples.studentName} {...validation.fieldProps('name', setName)} />
          </label>
          <FieldError {...validation.fieldError('name')} />
        </div>
        <div className="form-field">
          <label>Program of interest (optional)
            <input value={program} placeholder={fieldExamples.program} {...validation.fieldProps('program', setProgram)} />
          </label>
          <FieldError {...validation.fieldError('program')} />
        </div>
        <div className="workspace-actions">
          <PendingButton type="submit" className="desk-primary" disabled={unchanged} pending={busy} pendingLabel="Saving…">Save changes</PendingButton>
          <Link href="/chat">Back to chat</Link>
        </div>
        {error && <p className="workspace-error" role="alert">{error}</p>}
      </form>
    </section>
  </WorkspacePage>;
}

export default function ProfilePage() {
  const { guestId, guestError, lead, setLead, connectGuest } = useUserArea();
  if (guestError) return <WorkspacePage title="Your profile" narrow>
    <section className="workspace-page-section workspace-card">
      <p role="alert">Could not open your demo profile.</p>
      <button type="button" className="workspace-button" onClick={connectGuest}>Retry</button>
    </section>
  </WorkspacePage>;
  if (!guestId || lead === undefined) return <RouteLoading>Loading profile…</RouteLoading>;
  return <GuestProfileForm key={guestId} guestId={guestId} profile={lead} onSave={setLead} />;
}
