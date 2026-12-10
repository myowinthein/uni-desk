'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTransition, type MouseEvent } from 'react';
import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';

export function DeskViewSwitch({ href, label, accessibleLabel }: { href: string; label: string; accessibleLabel: string }) {
  const router = useRouter();
  const [switching, startSwitching] = useTransition();

  function switchView(event: MouseEvent<HTMLAnchorElement>) {
    if (switching) {
      event.preventDefault();
      return;
    }
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    startSwitching(() => router.push(href));
  }

  return <Link href={href} prefetch={false} className="desk-view-switch" onClick={switchView}
    aria-label={switching ? 'Switching…' : accessibleLabel} aria-busy={switching || undefined} aria-disabled={switching || undefined}>
    <span className="desk-view-switch-label" aria-hidden={switching}>
      <span className="desk-view-switch-symbol" aria-hidden="true">⇄</span>
      {label}
    </span>
    <span className="button-progress desk-view-switch-progress" aria-hidden={!switching}>
      <SpinnerIcon />Switching…
    </span>
  </Link>;
}
