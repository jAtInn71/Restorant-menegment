/** The shape of the last days next to a figure. The exact numbers are in the charts and reports. */
export function Sparkline({ points, className }: { points: number[]; className?: string }) {
  const max = Math.max(...points, 1);
  const at = points.map((n, i) => [2 + (i * 96) / Math.max(points.length - 1, 1), 44 - (n / max) * 38] as const);
  const line = at.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden="true" className={className}>
      <polygon points={`2,47 ${line} 98,47`} fill="currentColor" opacity="0.1" />
      <polyline points={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
