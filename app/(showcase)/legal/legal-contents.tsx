'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './legal-document.module.css';

type Section = { id: string; title: string };

export function LegalContents({ sections, mobile = false }: { sections: Section[]; mobile?: boolean }) {
  const [active, setActive] = useState(sections[0]?.id);
  const navigation = useRef<HTMLElement>(null);

  useEffect(() => {
    if (mobile) return;
    let frame = 0;

    function update() {
      frame = 0;
      const scrollPadding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingBlockStart) || 0;
      let current = sections[0]?.id;
      for (const section of sections) {
        const heading = document.getElementById(section.id);
        if (heading && heading.getBoundingClientRect().top <= scrollPadding + 48) current = section.id;
        else break;
      }
      if (window.scrollY > 0 && Math.ceil(window.scrollY + window.innerHeight) >= document.documentElement.scrollHeight) {
        current = sections.at(-1)?.id ?? current;
      }
      setActive(current);

      // Scroll only the menu, so tracking a section never moves the document.
      const menu = navigation.current;
      if (!menu || menu.scrollHeight <= menu.clientHeight) return;
      const link = Array.from(menu.querySelectorAll('a')).find(item => item.getAttribute('href') === `#${current}`);
      if (!link) return;
      const bounds = menu.getBoundingClientRect();
      const item = link.getBoundingClientRect();
      if (item.top < bounds.top) menu.scrollTop += item.top - bounds.top;
      else if (item.bottom > bounds.bottom) menu.scrollTop += item.bottom - bounds.bottom;
    }

    function schedule() {
      if (!frame) frame = window.requestAnimationFrame(update);
    }

    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    window.addEventListener('hashchange', schedule);
    window.addEventListener('pageshow', schedule);
    update();
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('hashchange', schedule);
      window.removeEventListener('pageshow', schedule);
    };
  }, [sections, mobile]);

  const links = (
    <nav ref={navigation} aria-label="Document sections">
      {sections.map(section => (
        <a key={section.id} href={`#${section.id}`} aria-current={!mobile && active === section.id ? 'location' : undefined}
          onClick={mobile ? event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            document.getElementById(section.id)?.focus({ preventScroll: true });
            const details = event.currentTarget.closest('details');
            if (details) details.open = false;
          } : undefined}>
          {section.title}
        </a>
      ))}
    </nav>
  );

  if (mobile) return <details className={styles.mobileContents}><summary>On this page</summary>{links}</details>;

  return (
    <aside className={styles.contents} aria-label="On this page">
      <p>On this page</p>
      {links}
    </aside>
  );
}
