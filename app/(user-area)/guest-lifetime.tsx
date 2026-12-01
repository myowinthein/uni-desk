'use client';

import { useEffect, useState } from 'react';
import type { GuestLifetime as Lifetime } from '@/lib/guest-lifetime';
import { useUserArea } from './UserAreaContext';
import { PendingButton } from '@/app/components/PendingButton';
import { useToast } from '@/app/components/ToastProvider';

export function GuestLifetime() {
  const { guestId, lifetime, setLifetime, expired, setExpired, connectGuest, guestError, guestConnecting } = useUserArea();
  const showToast = useToast();
  const [minutes, setMinutes] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const expiry = lifetime?.expiresAt;
  useEffect(() => {
    if (!expiry || expired) return;
    const controller = new AbortController();
    let verifying = false;
    const tick = async () => {
      const remaining = expiry - Date.now();
      setMinutes(Math.max(0, Math.ceil(remaining / 60_000)));
      if (remaining > 0 || verifying) return;
      verifying = true;
      try {
        const response = await fetch('/api/guest', { signal: controller.signal, cache: 'no-store' });
        if (controller.signal.aborted) return;
        if (response.status === 401) setExpired(true);
        else if (response.ok) {
          const next = await response.json() as Lifetime & { guestId: string };
          if (next.guestId === guestId && !controller.signal.aborted) setLifetime(next);
          else if (!controller.signal.aborted) setExpired(true);
        }
      } catch {
        // Retry on the next tick if the connection dropped at expiry.
      } finally { verifying = false; }
    };
    void tick();
    const interval = setInterval(tick, 5_000);
    return () => { controller.abort(); clearInterval(interval); };
  }, [expiry, expired, guestId, setExpired, setLifetime]);

  async function extend() {
    setError(''); setBusy(true);
    try {
      const response = await fetch('/api/guest', { method: 'PATCH' });
      if (!response.ok) {
        if (response.status === 401) setExpired(true);
        throw new Error((await response.json())?.error || 'Could not extend your session.');
      }
      const next = await response.json() as Lifetime;
      setLifetime(next);
      showToast('Guest session extended.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not extend your session.');
    } finally { setBusy(false); }
  }

  if (!lifetime) return null;
  return <section className="workspace-lifetime workspace-lifetime-compact" aria-label="Guest session">
    {expired ? <>
      <p role="status">Your guest session has expired.</p>
      <PendingButton className="desk-primary" onClick={connectGuest} pending={guestConnecting} pendingLabel="Starting…">
        Start a new guest session
      </PendingButton>
      {guestError && <p role="alert">Could not start a guest session. Try again.</p>}
    </> : <>
      <p role={minutes !== null && minutes <= 10 ? 'status' : undefined}>Guest session{minutes !== null && ` · ${minutes} min left`}</p>
      {lifetime.expiresAt < lifetime.maxExpiresAt && <PendingButton className="workspace-button" onClick={extend}
        pending={busy} pendingLabel="Extending…">Extend by 1 h</PendingButton>}
    </>}
    {error && !expired && <p role="alert" className="workspace-error">{error}</p>}
  </section>;
}
