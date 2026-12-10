'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { PendingButton } from '@/app/components/PendingButton';

export function SessionUnavailable() {
  const router = useRouter();
  const [checking, startTransition] = useTransition();

  return <main className="desk-theme workspace-gate workspace-session-recovery">
    <section className="workspace-card workspace-gate-card" aria-labelledby="session-unavailable-title">
      <h1 id="session-unavailable-title">Couldn’t verify your session</h1>
      <PendingButton className="workspace-button" pending={checking} pendingLabel="Checking…"
        onClick={() => startTransition(() => router.refresh())}>Try again</PendingButton>
    </section>
  </main>;
}
