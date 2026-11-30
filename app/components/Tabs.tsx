'use client';

import type { KeyboardEvent, ReactNode } from 'react';

interface TabListProps {
  id: string;
  label: string;
  labels: readonly ReactNode[];
  selected: number;
  onSelect: (index: number) => void;
}

export function TabList({ id, label, labels, selected, onSelect }: TabListProps) {
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = (index - 1 + labels.length) % labels.length; break;
      case 'ArrowRight': next = (index + 1) % labels.length; break;
      case 'Home': next = 0; break;
      case 'End': next = labels.length - 1; break;
      default: return;
    }
    event.preventDefault();
    document.getElementById(`${id}-tab-${next}`)?.focus();
    onSelect(next);
  };

  return (
    <div className="tab-list" role="tablist" aria-label={label}>
      {labels.map((content, index) => (
        <button
          key={index}
          id={`${id}-tab-${index}`}
          type="button"
          role="tab"
          aria-selected={index === selected}
          aria-controls={`${id}-panel-${index}`}
          tabIndex={index === selected ? 0 : -1}
          onClick={() => onSelect(index)}
          onFocus={(event) => event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })}
          onKeyDown={(event) => handleKeyDown(event, index)}
        >
          {content}
        </button>
      ))}
    </div>
  );
}

export function TabPanel({ id, index, selected, focusable = true, children }: {
  id: string; index: number; selected: number; focusable?: boolean; children: ReactNode;
}) {
  return (
    <div
      className="tab-panel"
      id={`${id}-panel-${index}`}
      role="tabpanel"
      aria-labelledby={`${id}-tab-${index}`}
      hidden={index !== selected}
      tabIndex={focusable ? 0 : undefined}
    >
      {children}
    </div>
  );
}
