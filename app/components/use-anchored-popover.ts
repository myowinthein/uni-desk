import { useEffect, useRef, type RefObject } from 'react';

export function useAnchoredPopover<T extends HTMLElement>(
  anchorRef: RefObject<HTMLButtonElement>,
  open: boolean,
  align: 'start' | 'end',
  content?: string,
) {
  const popoverRef = useRef<T>(null);

  useEffect(() => {
    const anchor = anchorRef.current;
    const popover = popoverRef.current;
    if (!open || !anchor || !popover) return;

    const placePopover = () => {
      const bounds = anchor.getBoundingClientRect();
      const { clientWidth, clientHeight } = document.documentElement;
      const edge = 8;
      const gap = 6;
      const above = Math.max(0, bounds.top - gap - edge);
      const below = Math.max(0, clientHeight - bounds.bottom - gap - edge);

      popover.style.removeProperty('--anchored-popover-room');
      const placeAbove = popover.offsetHeight > below && above > below;
      popover.style.setProperty('--anchored-popover-room', `${placeAbove ? above : below}px`);
      const width = popover.offsetWidth;
      const left = align === 'start' ? bounds.left : bounds.right - width;
      const top = placeAbove ? bounds.top - gap - popover.offsetHeight : bounds.bottom + gap;
      popover.style.left = `${Math.max(edge, Math.min(left, clientWidth - width - edge))}px`;
      popover.style.top = `${top}px`;
      popover.style.visibility = bounds.bottom > 0 && bounds.top < clientHeight ? 'visible' : 'hidden';
    };
    const followAnchor = (event: Event) => {
      if (event.target !== popover) placePopover();
    };

    placePopover();
    window.addEventListener('resize', placePopover);
    window.addEventListener('scroll', followAnchor, true);
    return () => {
      window.removeEventListener('resize', placePopover);
      window.removeEventListener('scroll', followAnchor, true);
    };
  }, [anchorRef, open, align, content]);

  return popoverRef;
}
