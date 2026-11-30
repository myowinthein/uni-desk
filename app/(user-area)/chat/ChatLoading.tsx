import { RouteLoading } from '@/app/components/RouteLoading';

export function GuestConnectionError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="desk-history">
      <section className="desk-welcome">
        <h1>Could not start a guest session</h1>
        <p role="alert">Check your connection and try again.</p>
        <button type="button" className="desk-primary" onClick={onRetry} style={{ marginTop: 16 }}>Try again</button>
      </section>
    </div>
  );
}

export function ChatLoading() {
  return <RouteLoading>Loading chat…</RouteLoading>;
}
