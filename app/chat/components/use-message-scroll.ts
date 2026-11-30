import { useCallback, useLayoutEffect, useRef, type UIEvent } from 'react';
import type { SessionMessage } from '@/lib/types';

const FOLLOW_DISTANCE = 80;

function distanceFromEnd(history: HTMLDivElement) {
  return history.scrollHeight - history.clientHeight - history.scrollTop;
}

export function useMessageScroll(sessionId: string | null, messages: SessionMessage[], status?: string | null) {
  const historyRef = useRef<HTMLDivElement | null>(null);
  const following = useRef(true);
  const previousSession = useRef(sessionId);

  const scrollToEnd = useCallback(() => {
    const history = historyRef.current;
    if (!history || (document.activeElement !== history && history.contains(document.activeElement))) return;

    const distance = distanceFromEnd(history);
    if (distance < 1) return;

    // Keep short transitions within the follow threshold so their scroll events keep following.
    const smooth = distance <= FOLLOW_DISTANCE && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    history.scrollTo({ top: history.scrollHeight, behavior: smooth ? 'smooth' : 'instant' });
  }, []);

  const attachHistory = useCallback((history: HTMLDivElement | null) => {
    historyRef.current = history;
    if (history && following.current) scrollToEnd();
  }, [scrollToEnd]);

  const onHistoryScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    following.current = distanceFromEnd(event.currentTarget) <= FOLLOW_DISTANCE;
  }, []);

  const followLatest = useCallback(() => {
    following.current = true;
    scrollToEnd();
  }, [scrollToEnd]);

  useLayoutEffect(() => {
    if (previousSession.current !== sessionId) {
      previousSession.current = sessionId;
      following.current = true;
    }
    if (following.current) scrollToEnd();
  }, [sessionId, messages, status, scrollToEnd]);

  return { historyRef: attachHistory, onHistoryScroll, followLatest };
}
