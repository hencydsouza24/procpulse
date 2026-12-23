import {useState, type KeyboardEvent, type PointerEvent, type ReactNode} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Card} from '@astryxdesign/core/Card';
import {Text} from '@astryxdesign/core/Text';
import type {Values} from '@/api/types.ts';
import {when} from '@/lib/format.ts';

type Series = {name: string; values: Values};

// This order passes the colour-blindness checks in light and dark, so keep it.
export const COLORS = ['blue', 'brown', 'cyan', 'red', 'purple'].map(c => `var(--color-data-categorical-${c})`);
export const WIDTH = 600;
export const HEIGHT = 140;

/** Title, legend with the values under the pointer (or the latest), the plot, and its time span. */
export function Plot({title, at, series, colors, format, top, actions, children}: {
  title: string; at: number[]; series: Series[]; colors: string[]; format: (v: number) => string; top: number; actions?: ReactNode; children: ReactNode;
}) {
  const [cursor, setCursor] = useState<number>();
  const last = at.length - 1;
  const endsNow = Date.now() - at[last] < 2 * (at[last] - at[last - 1]);
  const clamp = (i: number) => Math.min(Math.max(i, 0), last);
  const track = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setCursor(clamp(Math.floor(((event.clientX - box.left) / box.width) * at.length)));
  };
  const keys = (event: KeyboardEvent) => {
    const step = {ArrowLeft: -1, ArrowRight: 1}[event.key];
    if (step) setCursor(clamp((cursor ?? last) + step));
  };
  const shown = (values: Values) => (cursor === undefined ? values.findLast(v => v !== null) : values[cursor]);
  const x = (((cursor ?? 0) + 0.5) / at.length) * WIDTH;

  return (
    <Card>
      <VStack gap={2}>
        <HStack hAlign="between" vAlign="center" gap={2}>
          <Text type="label">{title}</Text>
          <HStack gap={2} vAlign="center">
            <Text type="supporting" color="secondary">top {format(top)}</Text>
            {actions}
          </HStack>
        </HStack>
        <HStack gap={3} wrap="wrap">
          {series.map((s, i) => {
            const value = shown(s.values);
            return (
              <HStack key={s.name} gap={1} vAlign="center">
                <svg width={10} height={10} style={{flexShrink: 0}} aria-hidden><rect width={10} height={10} rx={2} fill={colors[i]} /></svg>
                <Text type="supporting">{s.name} {value === null || value === undefined ? '-' : format(value)}</Text>
              </HStack>
            );
          })}
        </HStack>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width="100%" height={HEIGHT} preserveAspectRatio="none" role="img" tabIndex={0}
          aria-label={`${title}. ${series.map(s => `${s.name}: ${format(shown(s.values) ?? 0)}`).join(', ')}. Arrow keys move through time.`}
          onPointerMove={track} onPointerLeave={() => setCursor(undefined)} onKeyDown={keys} onBlur={() => setCursor(undefined)}>
          {[0.5, 1].map(y => <line key={y} x1={0} x2={WIDTH} y1={HEIGHT * y - 1} y2={HEIGHT * y - 1} stroke="var(--color-border)" vectorEffect="non-scaling-stroke" />)}
          {children}
          {cursor !== undefined && <line x1={x} x2={x} y1={0} y2={HEIGHT} stroke="var(--color-border-emphasized)" vectorEffect="non-scaling-stroke" />}
        </svg>
        <HStack hAlign="between">
          <Text type="supporting" color="secondary">{when(at[0])}</Text>
          {cursor !== undefined && <Text type="supporting">{when(at[cursor])}</Text>}
          <Text type="supporting" color="secondary">{endsNow ? 'now' : when(at[last])}</Text>
        </HStack>
      </VStack>
    </Card>
  );
}

export function Lines({title, at, series, format, max, isArea, actions}: {
  title: string; at: number[]; series: Series[]; format: (v: number) => string; max?: number; isArea?: boolean; actions?: ReactNode;
}) {
  const top = max ?? Math.max(1, ...series.flatMap(s => s.values.map(v => v ?? 0)));
  const x = (i: number) => ((i + 0.5) / at.length) * WIDTH;
  const y = (v: number) => HEIGHT - 2 - (v / top) * (HEIGHT - 4);
  /** The space under the line, one closed shape per unbroken stretch. */
  const area = (values: Values) =>
    values.map((v, i) => {
      if (v === null) return '';
      const isFirst = (values[i - 1] ?? null) === null;
      const isLast = (values[i + 1] ?? null) === null;
      return (isFirst ? `M${x(i)},${HEIGHT}` : '') + `L${x(i)},${y(v)}` + (isLast ? `L${x(i)},${HEIGHT}Z` : '');
    }).join('');
  const line = (values: Values) => {
    let path = '';
    values.forEach((v, i) => {
      if (v === null) return;
      const point = `${x(i)},${y(v)}`;
      const isStart = i === 0 || values[i - 1] === null;
      // A lone reading gets a short dash, or it would not show.
      path += (isStart ? `M${point}` : `L${point}`) + (isStart && (values[i + 1] ?? null) === null ? 'h4' : '');
    });
    return path;
  };
  return (
    <Plot title={title} at={at} series={series} colors={COLORS} format={format} top={top} actions={actions}>
      {isArea && series.map((s, i) => <path key={s.name} d={area(s.values)} fill={COLORS[i]} fillOpacity={0.18} />)}
      {series.map((s, i) => <path key={s.name} d={line(s.values)} fill="none" stroke={COLORS[i]} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
    </Plot>
  );
}
