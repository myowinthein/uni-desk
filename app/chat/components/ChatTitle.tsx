'use client';

import { useEffect, useRef, useState } from 'react';
import { displayChatTitle } from '@/lib/chat-title';

export function ChatTitle({ title: savedTitle, heading: Heading = 'h1', id }: { title: string; heading?: 'h1' | 'h2'; id?: string }) {
  const title = displayChatTitle(savedTitle);
  const textRef = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const text = textRef.current;
    if (!text) return;
    const measure = () => setClipped(text.scrollWidth > text.clientWidth || text.scrollHeight > text.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(text);
    document.fonts.addEventListener('loadingdone', measure);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', measure);
    };
  }, [title]);

  return (
    <Heading id={id} className="desk-chat-title" title={clipped ? title : undefined}
      tabIndex={clipped ? 0 : undefined} onBlur={() => setDismissed(false)}
      onKeyDown={(event) => { if (event.key === 'Escape') setDismissed(true); }}>
      <span ref={textRef} className="desk-chat-title-text" data-clipped={clipped} dir="auto">{title}</span>
      {clipped && !dismissed && <span className="desk-chat-title-preview" aria-hidden="true" dir="auto">{title}</span>}
    </Heading>
  );
}
