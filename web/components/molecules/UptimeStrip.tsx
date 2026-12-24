import {WIDTH} from '@/components/molecules/Plot.tsx';

const state = (v: number | null) => (v === null ? 'not reported' : v === 1 ? 'up' : v === 0 ? 'down' : `up ${Math.floor(v * 1000) / 10}%`);
const color = (v: number | null) => (v === null ? 'var(--color-border)' : `var(--color-data-categorical-${v === 1 ? 'green' : v === 0 ? 'red' : 'orange'})`);

export const STRIP_LEGEND = 'Green up, orange partly, tall red down, grey not reported.';

/** Up and down over time, one bar per moment: 1 is up, 0 is down, null was not reported. */
export default function UptimeStrip({at, values, label, format}: {at: number[]; values: (number | null)[]; label: string; format: (at: number) => string}) {
  const width = WIDTH / at.length;
  return (
    <svg viewBox={`0 0 ${WIDTH} 18`} width="100%" height={18} preserveAspectRatio="none" role="img" aria-label={label}>
      {values.map((v, i) => (
        <rect key={at[i]} x={i * width + 1} y={v === 0 ? 0 : 3} width={width - 2} height={v === 0 ? 18 : 12} fill={color(v)}>
          <title>{`${format(at[i])}: ${state(v)}`}</title>
        </rect>
      ))}
    </svg>
  );
}
