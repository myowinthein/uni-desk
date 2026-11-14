'use client';

import { useEffect, useState } from 'react';
import { MAX_MESSAGE_LENGTH } from '@/lib/message-limits';

export function MessageLengthHint({ id, value, composing }: { id: string; value: string; composing: boolean }) {
  const length = value.trim().length;
  const show = length >= MAX_MESSAGE_LENGTH * 0.8;
  const over = length > MAX_MESSAGE_LENGTH;
  const message = over
    ? `${length - MAX_MESSAGE_LENGTH} ${length - MAX_MESSAGE_LENGTH === 1 ? 'character' : 'characters'} over the ${MAX_MESSAGE_LENGTH}-character limit`
    : `${length} / ${MAX_MESSAGE_LENGTH} characters`;
  const [announcement, setAnnouncement] = useState('');
  useEffect(() => {
    if (composing) return;
    const timer = window.setTimeout(() => setAnnouncement(show ? message : ''), 650);
    return () => window.clearTimeout(timer);
  }, [composing, message, show]);
  return <>
    <p id={id} hidden={!show} className="message-length" data-over={over && !composing}>{message}</p>
    <span className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</span>
  </>;
}
