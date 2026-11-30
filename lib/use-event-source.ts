'use client';
import { useEffect, useRef } from 'react';

const RECONNECT_DELAY_MS = 3000;

export function useEventSource(
  url: string | null,
  onMessage: (e: MessageEvent) => void,
  onReconnect?: () => void,
  syncOnOpen = false,
) {
  const handlers = useRef({ onMessage, onReconnect });
  handlers.current = { onMessage, onReconnect };

  useEffect(() => {
    if (!url) return;
    let source: EventSource | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let reconnecting = false;

    const connect = () => {
      const connection = new EventSource(url);
      source = connection;
      connection.onmessage = (event) => {
        if (source === connection) handlers.current.onMessage(event);
      };
      connection.onopen = () => {
        if (source !== connection || (!reconnecting && !syncOnOpen)) return;
        reconnecting = false;
        handlers.current.onReconnect?.();
      };
      connection.onerror = () => {
        if (source !== connection) return;
        source = undefined;
        connection.close();
        reconnecting = true;
        retry = setTimeout(connect, RECONNECT_DELAY_MS);
      };
    };

    connect();
    return () => {
      clearTimeout(retry);
      const connection = source;
      source = undefined;
      connection?.close();
    };
  }, [url, syncOnOpen]);
}
