export type DeskMetrics = {
  conversations: number;
  people: number;
  sources: number;
  messages: number;
  aiReplies: number;
  handoffs: number;
};

export function DeskMetricsCards({ metrics, peopleLabel, handoffLabel = 'Staff handoffs' }: { metrics: DeskMetrics; peopleLabel: string; handoffLabel?: string }) {
  const items = [
    ['Conversations', metrics.conversations],
    [peopleLabel, metrics.people],
    ['Sources', metrics.sources],
    ['Messages', metrics.messages],
    ['AI replies', metrics.aiReplies],
    [handoffLabel, metrics.handoffs],
  ] as const;
  return (
    <dl className="desk-metrics">
      {items.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value.toLocaleString()}</dd></div>
      ))}
    </dl>
  );
}
