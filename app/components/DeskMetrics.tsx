export function DeskMetrics({ items }: { items: ReadonlyArray<readonly [string, number | string]> }) {
  return (
    <dl className="desk-metrics">
      {items.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{typeof value === 'number' ? value.toLocaleString() : value}</dd></div>
      ))}
    </dl>
  );
}
