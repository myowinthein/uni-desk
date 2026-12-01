import type { CSSProperties } from 'react';

export const popoverItemStyle: CSSProperties = {
  display: 'block',
  width: '100%',
  textAlign: 'left',
  padding: '9px 12px',
  fontSize: 13,
  border: 'none',
  borderRadius: 7,
  background: 'transparent',
  cursor: 'pointer',
  color: 'var(--text)',
  fontFamily: 'inherit',
};

export const navLinkStyle = (active: boolean): CSSProperties => ({
  borderRadius: 6,
  fontSize: 14,
  color: active ? 'var(--text)' : 'var(--text-3)',
  background: active ? 'var(--bg-surface)' : 'transparent',
  cursor: 'pointer',
});
