'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './legal-document.module.css';

type Section = { id: string; title: string };

export function LegalContents({ sections }: { sections: Section[] }) {
  const [active, setActive] = useState(sections[0]?.id);
  const navigation = useRef<HTMLElement>(null);

  useEffect(() => {
    let frame = 0;

    function update() {
      frame = 0;
      let current = sections[0]?.id;
      for (const section of sections) {
        const heading = document.getElementById(section.id);
        if (heading && heading.getBoundingClientRect().top <= 48) current = section.id;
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
  }, [sections]);

  return (
    <aside className={styles.contents} aria-label="On this page">
      <p>On this page</p>
      <nav ref={navigation} aria-label="Document sections">
        {sections.map(section => (
          <a key={section.id} href={`#${section.id}`} aria-current={active === section.id ? 'location' : undefined}>
            {section.title}
          </a>
        ))}
      </nav>
    </aside>
  );
}
