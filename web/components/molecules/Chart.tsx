import {useState, type PointerEvent} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import Line, {WIDTH} from '@/components/atoms/Line.tsx';
import {when} from '@/lib/format.ts';

/** One series, so no legend: the title names it and the readout shows the value under the pointer. */
export default function Chart({title, points, format}: {title: string; points: {at: number; value: number}[]; format: (value: number) => string}) {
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
        {hover !== undefined && shown ? when(shown.at) : summary}
      </Text>
    </VStack>
  );
}
