'use client';

import { useState } from 'react';
import Link from 'next/link';
import { RouteLoading } from '@/app/components/RouteLoading';
import { PendingButton } from '@/app/components/PendingButton';
import { useToast } from '@/app/components/ToastProvider';
import { WorkspacePage } from '@/app/workspace/workspace-page';
import type { LeadData } from '@/lib/types';
import { useUserArea } from '../UserAreaContext';

function GuestProfileForm({ guestId, profile, onSave }: { guestId: string; profile: LeadData | null; onSave: (lead: LeadData) => void }) {
  const showToast = useToast();
  const [name, setName] = useState(profile?.name ?? 'Jamie');
  const [program, setProgram] = useState(profile?.programOfInterest ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const response = await fetch(`/api/guest/${guestId}/lead`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, programOfInterest: program }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error);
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
      <form className="workspace-form workspace-profile-form" onSubmit={save}>
        <label>Display name<input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>Program of interest (optional)<input maxLength={120} value={program} onChange={(event) => setProgram(event.target.value)} /></label>
        <div className="workspace-actions">
          <PendingButton type="submit" className="desk-primary" pending={busy} pendingLabel="Saving…">Save profile</PendingButton>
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
