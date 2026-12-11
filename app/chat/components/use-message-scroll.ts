import { useCallback, useLayoutEffect, useRef, type UIEvent } from 'react';
import type { SessionMessage } from '@/lib/types';

const FOLLOW_DISTANCE = 80;
export type MessageScrollPositions = Map<string, number>;
export type MessageJump = { messageId: string; onReached: () => void };

function distanceFromEnd(history: HTMLDivElement) {
  return history.scrollHeight - history.clientHeight - history.scrollTop;
}

export function useMessageScroll(sessionId: string | null, messages: SessionMessage[], status?: string | null, positions?: MessageScrollPositions, jump?: MessageJump) {
  const historyRef = useRef<HTMLDivElement | null>(null);
  const resizeObserver = useRef<ResizeObserver>();
  const viewportSize = useRef<{ width: number; height: number }>();
  const following = useRef(true);
  const previousSession = useRef(sessionId);

  const scrollToEnd = useCallback((animate = true) => {
    const history = historyRef.current;
    if (!history || (document.activeElement !== history && history.contains(document.activeElement))) return;

    viewportSize.current = { width: history.clientWidth, height: history.clientHeight };
    const distance = distanceFromEnd(history);
    if (distance < 1) return;

    // Keep short transitions within the follow threshold so their scroll events keep following.
    const smooth = animate && distance <= FOLLOW_DISTANCE && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    history.scrollTo({ top: history.scrollHeight, behavior: smooth ? 'smooth' : 'instant' });
  }, []);

  const attachHistory = useCallback((history: HTMLDivElement | null) => {
    resizeObserver.current?.disconnect();
    resizeObserver.current = undefined;
    historyRef.current = history;
    viewportSize.current = undefined;
    if (!history) return;

    const saved = sessionId ? positions?.get(sessionId) : undefined;
    if (saved !== undefined) {
      following.current = false;
      history.scrollTop = saved;
    } else if (following.current) {
      scrollToEnd(false);
    }

    // The composer and viewport can resize the history without changing its messages.
    const observer = new ResizeObserver(() => {
      const width = history.clientWidth;
      const height = history.clientHeight;
      if (width === viewportSize.current?.width && height === viewportSize.current?.height) return;
      viewportSize.current = { width, height };
      if (following.current) scrollToEnd(false);
    });
    observer.observe(history);
    resizeObserver.current = observer;
  }, [positions, scrollToEnd, sessionId]);

  const onHistoryScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    following.current = distanceFromEnd(event.currentTarget) <= FOLLOW_DISTANCE;
    if (!positions || !sessionId) return;
    if (following.current) positions.delete(sessionId);
    else positions.set(sessionId, event.currentTarget.scrollTop);
  }, [positions, sessionId]);

  const followLatest = useCallback(() => {
    following.current = true;
    if (sessionId) positions?.delete(sessionId);
    scrollToEnd();
  }, [positions, scrollToEnd, sessionId]);

  useLayoutEffect(() => {
    if (previousSession.current !== sessionId) {
      previousSession.current = sessionId;
      following.current = !sessionId || !positions?.has(sessionId);
    }
    if (jump) {
      const message = historyRef.current?.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(jump.messageId)}"]`);
      if (message) {
        following.current = false;
        message.focus({ preventScroll: true });
        message.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
        jump.onReached();
        return;
      }
    }
    if (following.current) scrollToEnd();
  }, [sessionId, messages, status, scrollToEnd, positions, jump]);

  return { historyRef: attachHistory, onHistoryScroll, followLatest };
}
