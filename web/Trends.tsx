import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Link} from '@astryxdesign/core/Link';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import RangeControl from './RangeControl.tsx';
import {COLORS, HEIGHT, Lines, Plot, WIDTH, when, type Values} from './Plot.tsx';
import {usePoll} from './usePoll.ts';
import {bytes, processHref} from './format.ts';

type TrendData = {
  at: number[];
  processes: {server: string; id: number; name: string; cpu: Values; memory: Values; online: Values; uptime: number}[];
  hosts: {server: string; cpu: Values; memory: Values; disk: Values}[];
  exceptions: number[]; starts: number[]; out: number[]; err: number[];
};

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
        <RangeControl value={range} onChange={setRange} />
      </HStack>
      {error && <Text>{error}</Text>}
      {!data && !error && <Skeleton height={240} />}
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
