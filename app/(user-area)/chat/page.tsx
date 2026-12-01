'use client';

import dynamic from 'next/dynamic';
import { useUserArea } from '../UserAreaContext';
import { ChatLoading, GuestConnectionError } from './ChatLoading';

const GuestConversation = dynamic(() => import('./GuestConversation'), {
  ssr: false,
  loading: ChatLoading,
});

export default function ChatPage() {
  const { guestId, guestError, connectGuest } = useUserArea();
  if (guestError) return <GuestConnectionError onRetry={connectGuest} />;
  if (!guestId) return <ChatLoading />;
  return <GuestConversation key={guestId} guestId={guestId} />;
}
