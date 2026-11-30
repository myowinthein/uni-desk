'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { LeadForm } from '@/app/chat/components/LeadForm';
import { useUserArea } from '../UserAreaContext';
import { ChatLoading } from './ChatLoading';

const GuestConversation = dynamic(() => import('./GuestConversation'), {
  ssr: false,
  loading: ChatLoading,
});

export default function ChatPage() {
  const { guestId, lead, setLead } = useUserArea();
  const [hasSources, setHasSources] = useState<boolean | null>(null);
  const hasLead = Boolean(lead);

  useEffect(() => {
    if (!hasLead) return;
    const controller = new AbortController();
    const { signal } = controller;

    fetch('/api/sources', { signal })
      .then((r) => r.json())
      .then((sources) => {
        if (!signal.aborted) setHasSources(Array.isArray(sources) && sources.length > 0);
      })
      .catch(() => { if (!signal.aborted) setHasSources(false); });

    return () => controller.abort();
  }, [hasLead]);

  if (lead === undefined || !guestId) return <ChatLoading />;
  if (!lead) return <LeadForm guestId={guestId} onComplete={setLead} />;
  return <GuestConversation guestId={guestId} hasSources={hasSources} />;
}
