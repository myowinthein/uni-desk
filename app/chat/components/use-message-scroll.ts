import { useEffect, useRef } from 'react';
import type { SessionMessage } from '@/lib/types';

export function useMessageScroll(messages: SessionMessage[], loading = false) {
  const historyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const history = historyRef.current;
    if (!history || history.contains(document.activeElement)) return;

    // Scroll the history without moving the browser's sequential focus starting point.
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
    history.scrollTo({ top: history.scrollHeight, behavior });
  }, [messages, loading]);

  return historyRef;
}
