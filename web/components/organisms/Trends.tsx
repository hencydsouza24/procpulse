import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Link} from '@astryxdesign/core/Link';
import Reveal from '@/components/atoms/Reveal.tsx';
import RangeControl from '@/components/molecules/RangeControl.tsx';
import {COLORS, HEIGHT, Lines, Plot, WIDTH} from '@/components/molecules/Plot.tsx';
import UptimeStrip, {STRIP_LEGEND} from '@/components/molecules/UptimeStrip.tsx';
import {useTrends} from '@/api/queries.ts';
import type {TrendData} from '@/api/types.ts';
import {useRange} from '@/hooks/useRange.ts';
import {bytes, percentUp, processHref, when} from '@/lib/format.ts';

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
  return (
    <Card>
      <VStack gap={3}>
        <Text type="label">Up and down</Text>
        {processes.map(p => {
          const percent = percentUp(p.uptime);
          return (
            <VStack key={`${p.server}/${p.id}/${p.name}`} gap={1}>
              <HStack hAlign="between" gap={2}>
                <Link href={processHref(p.server, p.id)}>{label(p)}</Link>
                <Text type="supporting">{percent}</Text>
              </HStack>
              <UptimeStrip at={at} values={p.online} format={when} label={`${label(p)} was up ${percent} of the reported time`} />
            </VStack>
          );
        })}
        <Text type="supporting" color="secondary">{STRIP_LEGEND}</Text>
      </VStack>
    </Card>
  );
}

export default function Trends() {
  const [range, setRange] = useRange();
  const {data, error} = useTrends(range);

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
      <HStack gap={3} hAlign="between" vAlign="end" wrap="wrap">
        <Heading level={2}>Trends</Heading>
        <RangeControl value={range} onChange={setRange} />
      </HStack>
      {error && <Text>{error.message}</Text>}
      <Reveal data={data} height={240} gap={3} hasFailed={Boolean(error)}>{data => !processes.length ? <Text color="secondary">Nothing reported in this range yet.</Text> : (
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
      )}</Reveal>
    </VStack>
  );
}
