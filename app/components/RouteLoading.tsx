import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';

export function RouteLoading({ children }: { children: string }) {
  return <div className="route-loading" role="status"><SpinnerIcon />{children}</div>;
}
