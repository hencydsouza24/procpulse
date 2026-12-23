import {useState, type PointerEvent} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';

const WIDTH = 300;

function path(values: number[], height: number) {
  const min = Math.min(...values, 0);
  const span = Math.max(...values, 1) - min;
  return values
    .map((v, i) => `${i ? 'L' : 'M'}${(i / Math.max(values.length - 1, 1)) * WIDTH},${height - 2 - ((v - min) / span) * (height - 4)}`)
    .join('');
}

function Line({values, height}: {values: number[]; height: number}) {
  return (
    <path d={path(values, height)} fill="none" stroke="var(--color-data-categorical-blue)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
  );
}

export function Sparkline({values, label}: {values: number[]; label: string}) {
  return (
    <svg viewBox={`0 0 ${WIDTH} 24`} width="100%" height={24} preserveAspectRatio="none" role="img" aria-label={label}>
      {values.length > 1 && <Line values={values} height={24} />}
    </svg>
  );
}

/** One series, so no legend: the title names it and the readout shows the value under the pointer. */
export function Chart({title, points, format}: {title: string; points: {at: number; value: number}[]; format: (value: number) => string}) {
  const [hover, setHover] = useState<number>();
  const values = points.map(p => p.value);
  const shown = points[hover ?? points.length - 1];
  const summary = values.length ? `min ${format(Math.min(...values))} · max ${format(Math.max(...values))}` : 'no data yet';

  const track = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const index = Math.round(((event.clientX - box.left) / box.width) * (points.length - 1));
    setHover(Math.min(Math.max(index, 0), points.length - 1));
  };

  return (
    <VStack gap={2}>
      <HStack hAlign="between" vAlign="center" gap={2}>
        <Text type="label">{title}</Text>
        <Text type="label">{shown ? format(shown.value) : '-'}</Text>
      </HStack>
      <svg viewBox={`0 0 ${WIDTH} 96`} width="100%" height={96} preserveAspectRatio="none" role="img"
        aria-label={`${title}, ${summary}`} onPointerMove={track} onPointerLeave={() => setHover(undefined)}>
        <line x1={0} x2={WIDTH} y1={95} y2={95} stroke="var(--color-border)" vectorEffect="non-scaling-stroke" />
        {values.length > 1 && <Line values={values} height={96} />}
        {hover !== undefined && (
          <line x1={(hover / Math.max(points.length - 1, 1)) * WIDTH} x2={(hover / Math.max(points.length - 1, 1)) * WIDTH}
            y1={0} y2={96} stroke="var(--color-border-emphasized)" vectorEffect="non-scaling-stroke" />
        )}
      </svg>
      <Text type="supporting" color="secondary">
        {hover !== undefined && shown ? new Date(shown.at).toLocaleTimeString() : summary}
      </Text>
    </VStack>
  );
}
