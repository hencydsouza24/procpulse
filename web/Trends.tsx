import {useState, type KeyboardEvent, type PointerEvent, type ReactNode} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Link} from '@astryxdesign/core/Link';
import {Selector} from '@astryxdesign/core/Selector';
import {usePoll} from './usePoll.ts';
import {bytes, processHref} from './format.ts';

type Values = (number | null)[];
type Series = {name: string; values: Values};
type TrendData = {
  at: number[];
  processes: {server: string; id: number; name: string; cpu: Values; memory: Values; online: Values; uptime: number}[];
  hosts: {server: string; cpu: Values; memory: Values; disk: Values}[];
  exceptions: number[]; starts: number[]; out: number[]; err: number[];
};

// This order passes the colour-blindness checks in light and dark, so keep it.
const COLORS = ['blue', 'brown', 'cyan', 'red', 'purple'].map(c => `var(--color-data-categorical-${c})`);
const WIDTH = 600;
const HEIGHT = 140;
const when = (at: number) => new Date(at).toLocaleString([], {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});

/** Title, legend with the values under the pointer (or the latest), the plot, and its time span. */
function Plot({title, at, series, colors, format, top, children}: {
  title: string; at: number[]; series: Series[]; colors: string[]; format: (v: number) => string; top: number; children: ReactNode;
}) {
  const [cursor, setCursor] = useState<number>();
  const last = at.length - 1;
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
        <HStack hAlign="between" gap={2}>
          <Text type="label">{title}</Text>
          <Text type="supporting" color="secondary">top {format(top)}</Text>
        </HStack>
        <HStack gap={3} wrap="wrap">
          {series.map((s, i) => {
            const value = shown(s.values);
            return (
              <HStack key={s.name} gap={1} vAlign="center">
                <svg width={10} height={10} aria-hidden><rect width={10} height={10} rx={2} fill={colors[i]} /></svg>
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
          <Text type="supporting" color="secondary">now</Text>
        </HStack>
      </VStack>
    </Card>
  );
}

function Lines({title, at, series, format, max}: {title: string; at: number[]; series: Series[]; format: (v: number) => string; max?: number}) {
  const top = max ?? Math.max(1, ...series.flatMap(s => s.values.map(v => v ?? 0)));
  const line = (values: Values) => {
    let path = '';
    values.forEach((v, i) => {
      if (v === null) return;
      const point = `${((i + 0.5) / values.length) * WIDTH},${HEIGHT - 2 - (v / top) * (HEIGHT - 4)}`;
      const isStart = i === 0 || values[i - 1] === null;
      // A lone reading gets a short dash, or it would not show.
      path += (isStart ? `M${point}` : `L${point}`) + (isStart && (values[i + 1] ?? null) === null ? 'h4' : '');
    });
    return path;
  };
  return (
    <Plot title={title} at={at} series={series} colors={COLORS} format={format} top={top}>
      {series.map((s, i) => <path key={s.name} d={line(s.values)} fill="none" stroke={COLORS[i]} strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
    </Plot>
  );
}

function Bars({title, at, series, colors}: {title: string; at: number[]; series: {name: string; values: number[]}[]; colors: string[]}) {
  const top = Math.max(1, ...at.map((_, i) => series.reduce((sum, s) => sum + s.values[i], 0)));
  const width = WIDTH / at.length;
  return (
    <Plot title={title} at={at} series={series} colors={colors} format={v => v.toLocaleString()} top={top}>
      {at.map((time, i) => {
        let base = HEIGHT - 1;
        return series.map((s, n) => {
          if (!s.values[i]) return null;
          // Never thinner than 3, so a single exception among many starts still shows.
          const height = Math.max((s.values[i] / top) * (HEIGHT - 6), 3);
          base -= height;
          return <rect key={`${time}-${s.name}`} x={i * width + 1} y={base} width={width - 2} height={height} fill={colors[n]} stroke="var(--color-background-card)" strokeWidth={n ? 1 : 0} />;
        });
      })}
    </Plot>
  );
}

function Uptime({at, processes, label}: {at: number[]; processes: TrendData['processes']; label: (p: TrendData['processes'][number]) => string}) {
  const width = WIDTH / at.length;
  const state = (v: number | null) => (v === null ? 'not reported' : v === 1 ? 'up' : v === 0 ? 'down' : `up ${Math.round(v * 100)}%`);
  const color = (v: number | null) => (v === null ? 'var(--color-border)' : `var(--color-data-categorical-${v === 1 ? 'green' : v === 0 ? 'red' : 'orange'})`);
  return (
    <Card>
      <VStack gap={3}>
        <Text type="label">Up and down</Text>
        {processes.map(p => {
          const percent = `${(Math.floor(p.uptime * 10000) / 100).toFixed(2)}%`;
          return (
            <VStack key={`${p.server}/${p.id}/${p.name}`} gap={1}>
              <HStack hAlign="between" gap={2}>
                <Link href={processHref(p.server, p.id)}>{label(p)}</Link>
                <Text type="supporting">{percent}</Text>
              </HStack>
              <svg viewBox={`0 0 ${WIDTH} 18`} width="100%" height={18} preserveAspectRatio="none" role="img" aria-label={`${label(p)} was up ${percent} of the reported time`}>
                {p.online.map((v, i) => (
                  <rect key={at[i]} x={i * width + 1} y={v === 0 ? 0 : 3} width={width - 2} height={v === 0 ? 18 : 12} fill={color(v)}>
                    <title>{`${when(at[i])}: ${state(v)}`}</title>
                  </rect>
                ))}
              </svg>
            </VStack>
          );
        })}
        <Text type="supporting" color="secondary">Green up, orange partly, tall red down, grey not reported.</Text>
      </VStack>
    </Card>
  );
}

export default function Trends({onSignedOut}: {onSignedOut: () => void}) {
  const [range, setRange] = useState('1h');
  const {data, error} = usePoll<TrendData>(`/api/trends?range=${range}`, onSignedOut, 30_000);

  const processes = data?.processes ?? [];
  const isRepeated = (name: string) => processes.filter(p => p.name === name).length > 1;
  const label = (p: TrendData['processes'][number]) =>
    p.name + (isRepeated(p.name) ? ` #${p.id}` : '') + (new Set(processes.map(q => q.server)).size > 1 ? ` (${p.server})` : '');
  /** The heaviest few, then in name order so a colour stays with its app. */
  const busiest = (field: 'cpu' | 'memory') =>
    processes
      .map(p => ({name: label(p), values: p[field], total: p[field].reduce<number>((sum, v) => sum + (v ?? 0), 0)}))
      .sort((a, b) => b.total - a.total)
      .slice(0, COLORS.length)
      .sort((a, b) => a.name.localeCompare(b.name));
  const percent = (v: number) => `${v}%`;
  const note = processes.length > COLORS.length ? `, busiest ${COLORS.length} of ${processes.length}` : '';

  return (
    <VStack gap={3}>
      <HStack hAlign="between" vAlign="end">
        <Heading level={2}>Trends</Heading>
        <Selector label="Range" isLabelHidden options={[{value: '1h', label: 'Last hour'}, {value: '24h', label: 'Last day'}, {value: '7d', label: 'Last 7 days'}, {value: '30d', label: 'Last 30 days'}]} value={range} onChange={v => setRange(v ?? '1h')} />
      </HStack>
      {error && <Text>{error}</Text>}
      {!data && !error && <Text color="secondary">Loading…</Text>}
      {data && !processes.length && <Text color="secondary">Nothing reported in this range yet.</Text>}
      {data && processes.length > 0 && (
        <>
          <Uptime at={data.at} processes={processes} label={label} />
          <Grid columns={{minWidth: 320}} gap={3}>
            <Lines title={`CPU by app${note}`} at={data.at} series={busiest('cpu')} format={percent} />
            <Lines title={`Memory by app${note}`} at={data.at} series={busiest('memory')} format={bytes} />
            <Bars title="App starts and exceptions" at={data.at} colors={[COLORS[0], COLORS[3]]} series={[{name: 'Starts', values: data.starts}, {name: 'Exceptions', values: data.exceptions}]} />
            <Bars title="Log lines" at={data.at} colors={[COLORS[0], COLORS[3]]} series={[{name: 'Output', values: data.out}, {name: 'Error', values: data.err}]} />
            {data.hosts.map(h => (
              <Lines key={h.server} title={`${h.server}: server load`} at={data.at} max={100} format={percent}
                series={[{name: 'CPU', values: h.cpu}, {name: 'Memory', values: h.memory}, {name: 'Disk', values: h.disk}]} />
            ))}
          </Grid>
        </>
      )}
    </VStack>
  );
}
