import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';

export function RouteLoading({ children, fullPage = false }: { children: string; fullPage?: boolean }) {
  return <div className={fullPage ? 'route-loading route-loading-full-page' : 'route-loading'} role="status"><SpinnerIcon />{children}</div>;
}
