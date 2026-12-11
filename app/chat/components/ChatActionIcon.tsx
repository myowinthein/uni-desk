'use client';

import { forwardRef, useState, type ComponentPropsWithoutRef } from 'react';
import { SpinnerIcon } from './SpinnerIcon';

type ChatActionIconProps = ComponentPropsWithoutRef<'button'> & { label: string; pending?: boolean; showLabelWhenExpanded?: boolean };

export const ChatActionIcon = forwardRef<HTMLButtonElement, ChatActionIconProps>(function ChatActionIcon(
  { label, pending, showLabelWhenExpanded, children, className, onKeyDown, onBlur, onPointerEnter, ...props }, ref,
) {
  const [labelDismissed, setLabelDismissed] = useState(false);
  return <button {...props} ref={ref} type="button" className={className ? `chat-icon-action ${className}` : 'chat-icon-action'}
    aria-label={label} aria-busy={pending || undefined} data-label-when-expanded={showLabelWhenExpanded || undefined}
    onKeyDown={event => { if (event.key === 'Escape') setLabelDismissed(true); onKeyDown?.(event); }}
    onBlur={event => { setLabelDismissed(false); onBlur?.(event); }}
    onPointerEnter={event => { setLabelDismissed(false); onPointerEnter?.(event); }}>
    {pending ? <SpinnerIcon /> : children}
    {!pending && !labelDismissed && <span className="chat-icon-label" aria-hidden="true">{label}</span>}
  </button>;
});
