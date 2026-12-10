'use client';

import Image from 'next/image';
import { useId, useState } from 'react';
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
      { id: 'add-source', alt: 'The Staff Sources panel has Upload file and Import website buttons.' },
      { id: 'import-website', alt: 'The Import website dialog shows where to enter a public university page URL.' },
    ],
  },
  {
    label: 'Review activity',
    instruction: 'Open Dashboard in Staff view to see the chat activity and the source you added.',
    shots: [
      { id: 'workspace-dashboard', alt: 'The workspace dashboard shows totals for students, chats, messages, and sources after the test.' },
    ],
  },
] satisfies { label: string; instruction: string; shots: { id: keyof typeof captures; alt: string }[] }[];

const labels = steps.map(step => step.label);

export function GuideWalkthrough() {
  const id = useId();
  const [selected, setSelected] = useState(0);
  const { dark } = useTheme();
  const theme = dark ? 'dark' : 'light';

  return (
    <div className={styles.walkthrough}>
      <TabList id={id} label="Demo walkthrough steps" labels={labels} selected={selected} onSelect={setSelected} />
      {steps.map(({ label, instruction, shots }, index) => (
        <TabPanel key={label} id={id} index={index} selected={selected}>
          {selected === index && (
            <div className={styles.walkthroughPanel}>
              <p>{instruction}</p>
              <div className={styles.walkthroughShots}>
                {shots.map(({ id: shot, alt }) => {
                  const src = `/guide/${shot}-${theme}.webp`;
                  const { width, height } = captures[shot][theme];
                  return <a key={shot} className={styles.walkthroughShot} href={src} aria-label={`Open full-size screenshot. ${alt}`}>
                    <Image src={src} alt={alt} width={width} height={height} unoptimized />
                  </a>;
                })}
              </div>
            </div>
          )}
        </TabPanel>
      ))}
    </div>
  );
}
