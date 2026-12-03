'use client';

import { DeskNavigation } from '@/app/components/DeskNavigation';
import { DeskShell } from '@/app/components/DeskShell';

export function StudentEntryShell({ profile = false, children }: { profile?: boolean; children: React.ReactNode }) {
  return <DeskShell navigation={<DeskNavigation home="/" workspaceSections={{ collapseOnMobile: false }} links={[
    { href: '/workspace', label: 'Chat', current: !profile }, { href: '/workspace?view=profile', label: 'Profile', current: profile },
  ]} />}>{children}</DeskShell>;
}
