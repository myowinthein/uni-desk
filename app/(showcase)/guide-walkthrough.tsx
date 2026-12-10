'use client';

import Image from 'next/image';
import { useId, useRef, useState } from 'react';
import { TabList, TabPanel } from '@/app/components/Tabs';
import { useTheme } from '@/lib/use-theme';
import captures from './guide-captures.json';
import styles from './showcase.module.css';

const steps = [
  {
    label: 'Preview a source',
    instruction: 'In Staff view, open Sources and preview the Discover Uni sample.',
    shots: [
      { id: 'source-library', alt: 'The Staff source library lists Discover Uni and U.S. College Scorecard, each with a Preview button.' },
      { id: 'source-preview', alt: 'The Discover Uni preview shows BA Education with Psychology at the University of Bath as a four-year course.' },
    ],
  },
  {
    label: 'Ask a question',
    instruction: 'In Student view, ask how long the course lasts and check the reply.',
    shots: [
      { id: 'student-question', alt: 'The Student chat composer asks how long BA Education with Psychology takes at the University of Bath.' },
      { id: 'student-answer', alt: 'The chat answers that the course takes four years and shows the Discover Uni source.' },
    ],
  },
  {
    label: 'Add a source',
    instruction: 'In Staff view, upload a spreadsheet or choose Import website.',
    shots: [
      { id: 'add-source', alt: 'Staff Sources shows the newly uploaded Campus services sample in the source library.' },
      { id: 'import-website', alt: 'The Import website dialog shows where to enter a public university page URL.' },
    ],
  },
  {
    label: 'Review activity',
    instruction: 'Open Dashboard in Staff view to see the chat activity and the source you added.',
    shots: [
      { id: 'workspace-dashboard', alt: 'The Staff dashboard shows student activity, chat handling, reply times, and a mix of source types in a sample workspace.' },
    ],
  },
] satisfies { label: string; instruction: string; shots: { id: keyof typeof captures; alt: string }[] }[];

const labels = steps.map(step => step.label);
type Shot = (typeof steps)[number]['shots'][number];

export function GuideWalkthrough() {
  const id = useId();
  const [selected, setSelected] = useState(0);
  const [enlarged, setEnlarged] = useState<Shot>();
  const viewer = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const { dark } = useTheme();
  const theme = dark ? 'dark' : 'light';

  function screenshot(shot: Shot, loading?: 'eager') {
    const { width, height } = captures[shot.id][theme];
    return <Image src={`/guide/${shot.id}-${theme}.webp`} alt={shot.alt} width={width} height={height} loading={loading} unoptimized />;
  }

  return (
    <div className={styles.walkthrough}>
      <TabList id={id} label="Demo walkthrough steps" labels={labels} selected={selected} onSelect={setSelected} />
      {steps.map(({ label, instruction, shots }, index) => (
        <TabPanel key={label} id={id} index={index} selected={selected}>
          {selected === index && (
            <div className={styles.walkthroughPanel}>
              <p>{instruction}</p>
              <div className={styles.walkthroughShots}>
                {shots.map(shot => (
                  <button key={shot.id} type="button" className={styles.walkthroughShot} aria-haspopup="dialog"
                    aria-label={`Enlarge screenshot. ${shot.alt}`} onClick={event => {
                      trigger.current = event.currentTarget;
                      setEnlarged(shot);
                      viewer.current?.showModal();
                    }}>
                    {screenshot(shot)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </TabPanel>
      ))}
      <dialog ref={viewer} className={styles.walkthroughViewer} aria-label="Screenshot viewer"
        onClick={event => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }} onClose={() => {
          setEnlarged(undefined);
          trigger.current?.focus({ preventScroll: true });
        }}>
        <header>
          <p>{enlarged?.alt}</p>
          <button type="button" autoFocus onClick={() => viewer.current?.close()}>Close</button>
        </header>
        {enlarged && screenshot(enlarged, 'eager')}
      </dialog>
    </div>
  );
}
