'use client';
import { useEffect, useRef } from 'react';

const RECONNECT_DELAY_MS = 3000;

export function useEventSource(
  url: string | null,
  onMessage: (e: MessageEvent) => void,
  onReconnect?: () => void,
  syncOnOpen = false,
  onConnectionChange?: (state: 'live' | 'reconnecting') => void,
  pauseRetriesWhenHidden = false,
) {
  const handlers = useRef({ onMessage, onReconnect, onConnectionChange });
  handlers.current = { onMessage, onReconnect, onConnectionChange };

  useEffect(() => {
    if (!url) return;
    let source: EventSource | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let reconnecting = false;

    const connect = () => {
      if (pauseRetriesWhenHidden && document.hidden) return;
      const connection = new EventSource(url);
      source = connection;
      connection.onmessage = (event) => {
        if (source === connection) handlers.current.onMessage(event);
      };
      connection.onopen = () => {
        if (source !== connection) return;
        handlers.current.onConnectionChange?.('live');
        if (reconnecting || syncOnOpen) handlers.current.onReconnect?.();
        reconnecting = false;
      };
      connection.onerror = () => {
        if (source !== connection) return;
        source = undefined;
        connection.close();
        reconnecting = true;
        handlers.current.onConnectionChange?.('reconnecting');
        retry = setTimeout(() => { retry = undefined; connect(); }, RECONNECT_DELAY_MS);
      };
    };

    const onVisible = () => { if (!document.hidden && !source && !retry) connect(); };
    if (pauseRetriesWhenHidden) document.addEventListener('visibilitychange', onVisible);
    connect();
    return () => {
      if (pauseRetriesWhenHidden) document.removeEventListener('visibilitychange', onVisible);
      clearTimeout(retry);
      const connection = source;
      source = undefined;
      connection?.close();
    };
  }, [url, syncOnOpen, pauseRetriesWhenHidden]);
}
