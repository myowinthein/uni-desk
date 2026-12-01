import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';

type PendingButtonProps = ComponentPropsWithoutRef<'button'> & {
  pending: boolean;
  pendingLabel: ReactNode;
};

export const PendingButton = forwardRef<HTMLButtonElement, PendingButtonProps>(function PendingButton(
  { pending, pendingLabel, children, disabled, type = 'button', ...props },
  ref,
) {
  return (
    <button {...props} ref={ref} type={type} disabled={disabled || pending} aria-busy={pending || undefined}>
      {pending ? <span className="button-progress"><SpinnerIcon /><span>{pendingLabel}</span></span> : children}
    </button>
  );
});
