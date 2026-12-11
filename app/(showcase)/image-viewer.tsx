'use client';

import { useRef, useState, type ReactNode } from 'react';
import styles from './showcase.module.css';

export function ImageViewer({ label, fullSize, children }: {
  label: string;
  fullSize?: boolean;
  children: (open: (opener: HTMLButtonElement, image: ReactNode) => void) => ReactNode;
}) {
  const [image, setImage] = useState<ReactNode>();
  const viewer = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);

  function open(opener: HTMLButtonElement, content: ReactNode) {
    trigger.current = opener;
    setImage(content);
    viewer.current?.showModal();
  }

  return <>
    {children(open)}
    <dialog ref={viewer} className={styles.walkthroughViewer} data-full-size={fullSize || undefined} aria-label={label}
      onClick={event => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }} onClose={() => {
        setImage(undefined);
        trigger.current?.focus({ preventScroll: true });
      }}>
      <header>
        <button type="button" autoFocus onClick={() => viewer.current?.close()}>Close</button>
      </header>
      {fullSize && image ? <div className={styles.viewerCanvas} role="region" aria-label="Scrollable diagram" tabIndex={0}>
        {image}
      </div> : image}
    </dialog>
  </>;
}
