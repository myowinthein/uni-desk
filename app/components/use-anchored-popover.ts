import { useEffect, useRef, type RefObject } from 'react';

export function useAnchoredPopover<T extends HTMLElement>(
  anchorTarget: RefObject<HTMLElement> | HTMLElement | null,
  open: boolean,
  align: 'start' | 'center' | 'end',
  content?: string,
) {
  const popoverRef = useRef<T>(null);

  useEffect(() => {
    const anchor = anchorTarget && 'current' in anchorTarget ? anchorTarget.current : anchorTarget;
    const popover = popoverRef.current;
    if (!open || !anchor || !popover) return;

    const viewport = window.visualViewport;
    let intersects = false;
    const placePopover = () => {
      const bounds = anchor.getBoundingClientRect();
      const { clientWidth, clientHeight } = document.documentElement;
      const viewLeft = viewport?.offsetLeft ?? 0;
      const viewTop = viewport?.offsetTop ?? 0;
      const viewWidth = viewport?.width ?? clientWidth;
      const viewHeight = viewport?.height ?? clientHeight;
      const viewRight = viewLeft + viewWidth;
      const viewBottom = viewTop + viewHeight;
      const visible = intersects && bounds.right > viewLeft && bounds.left < viewRight
        && bounds.bottom > viewTop && bounds.top < viewBottom;
      popover.style.visibility = visible ? 'visible' : 'hidden';
      if (!visible) return;

      const edge = 8;
      const gap = 6;
      const above = Math.max(0, bounds.top - viewTop - gap - edge);
      const below = Math.max(0, viewBottom - bounds.bottom - gap - edge);

      popover.style.setProperty('--anchored-popover-width', `${Math.max(0, viewWidth - edge * 2)}px`);
      popover.style.removeProperty('--anchored-popover-room');
      const placeAbove = popover.offsetHeight > below && above > below;
      popover.style.setProperty('--anchored-popover-room', `${placeAbove ? above : below}px`);
      const width = popover.offsetWidth;
      const left = align === 'start' ? bounds.left : align === 'end' ? bounds.right - width : bounds.left + (bounds.width - width) / 2;
      const top = placeAbove ? bounds.top - gap - popover.offsetHeight : bounds.bottom + gap;
      popover.style.left = `${Math.max(viewLeft + edge, Math.min(left, viewRight - width - edge))}px`;
      popover.style.top = `${Math.max(viewTop + edge, Math.min(top, viewBottom - popover.offsetHeight - edge))}px`;
    };
    const followAnchor = (event: Event) => {
      if (event.target !== popover) placePopover();
    };

    const intersection = new IntersectionObserver(([entry]) => {
      intersects = entry.intersectionRect.width > 0 && entry.intersectionRect.height > 0;
      placePopover();
    });
    intersection.observe(anchor);
    const resize = new ResizeObserver(placePopover);
    resize.observe(anchor);
    resize.observe(popover);
    window.addEventListener('resize', placePopover);
    window.addEventListener('scroll', followAnchor, true);
    viewport?.addEventListener('resize', placePopover);
    viewport?.addEventListener('scroll', placePopover);
    return () => {
      intersection.disconnect();
      resize.disconnect();
      window.removeEventListener('resize', placePopover);
      window.removeEventListener('scroll', followAnchor, true);
      viewport?.removeEventListener('resize', placePopover);
      viewport?.removeEventListener('scroll', placePopover);
      popover.style.visibility = 'hidden';
    };
  }, [anchorTarget, open, align, content]);

  return popoverRef;
}
