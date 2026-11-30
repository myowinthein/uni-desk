import { SpinnerIcon } from '@/app/chat/components/SpinnerIcon';

export function ChatLoading() {
  return (
    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--text-3)', fontSize: 14 }}>
        <SpinnerIcon />
        Loading chat…
      </div>
    </div>
  );
}
