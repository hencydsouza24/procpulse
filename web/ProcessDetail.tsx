import {useState} from 'react';
import {Layout, LayoutContent} from '@astryxdesign/core/Layout';
import {Selector} from '@astryxdesign/core/Selector';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Link} from '@astryxdesign/core/Link';
import {Banner} from '@astryxdesign/core/Banner';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {Chart} from './Chart.tsx';
import Events from './Events.tsx';
import Controls from './Controls.tsx';
import ProcessSettings from './ProcessSettings.tsx';
import {LogView} from './Logs.tsx';
import {usePoll} from './usePoll.ts';
import {bytes, uptime, type Metrics, type Process, type MonitorEvent} from './format.ts';

type Sample = {at: number; cpu: number; memory: number; restarts: number; metrics: Metrics};
type Detail = {server: string; online: boolean; hasHelper: boolean; process: Process; history: Sample[]; events: MonitorEvent[]};

// Units for the metrics PM2 adds on its own; custom metrics show as plain numbers.
const units: Record<string, string> = {'Heap Size': ' MiB', 'Used Heap Size': ' MiB', 'Heap Usage': '%', 'Event Loop Latency': ' ms', 'Event Loop Latency p95': ' ms'};

export default function ProcessDetail({server, id, isAdmin, onSignedOut}: {server: string; id: number; isAdmin: boolean; onSignedOut: () => void}) {
  const [range, setRange] = useState('1h');
  const {data, error} = usePoll<Detail>(`/api/process?server=${encodeURIComponent(server)}&id=${id}&range=${range}`, onSignedOut);
  const back = <Link href="#/">Back to overview</Link>;

  if (!data) {
    return (
      <Layout content={<LayoutContent role="main" padding={4}><VStack gap={3}>{back}<Text>{error || 'Loading…'}</Text></VStack></LayoutContent>} />
    );
  }

  const {process: p, history} = data;
  const series = (read: (s: Sample) => number | undefined) =>
    history.flatMap(s => {
      const value = read(s);
      return value === undefined ? [] : [{at: s.at, value}];
    });
  const state = data.online ? p.status : 'server offline';
  const charts = [
    {title: 'CPU', points: series(s => s.cpu), format: (v: number) => `${v}%`},
    {title: 'Memory', points: series(s => s.memory), format: bytes},
    {title: 'Restarts', points: series(s => s.restarts), format: String},
    ...Object.keys(p.metrics).sort().map(name => ({
      title: name,
      points: series(s => s.metrics[name]),
      format: (v: number) => `${v}${units[name] ?? ''}`,
    })),
  ];

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent role="main" padding={4}>
          <VStack gap={4}>
            {back}
            {error && <Banner status="error" title={error} />}
            <HStack gap={2} vAlign="center">
              <StatusDot variant={state === 'online' ? 'success' : 'error'} label={state} />
              <Heading level={1}>{p.name}</Heading>
              <Text color="secondary">{state} on {server}</Text>
            </HStack>
            <MetadataList columns={3}>
              <MetadataListItem label="Uptime">{uptime(p)}</MetadataListItem>
              <MetadataListItem label="Restarts">{p.restarts}</MetadataListItem>
              <MetadataListItem label="PM2 id">{p.id}</MetadataListItem>
              <MetadataListItem label="Mode">{p.mode}</MetadataListItem>
              <MetadataListItem label="Script">{p.script}</MetadataListItem>
              <MetadataListItem label="Interpreter">{p.interpreter}</MetadataListItem>
            </MetadataList>
            {isAdmin && data.online && <Controls server={server} process={p} hasHelper={data.hasHelper} />}
            {isAdmin && data.online && data.hasHelper && <ProcessSettings key={`${server}/${id}`} server={server} id={id} name={p.name} />}
            <HStack gap={3}>
              <Selector label="History" options={['1h', '24h', '7d', '30d']} value={range} onChange={v => setRange(v ?? '1h')} />
            </HStack>
            <Grid columns={{minWidth: 300}} gap={3}>
              {charts.map(chart => <Card key={chart.title}><Chart {...chart} /></Card>)}
            </Grid>
            <LogView server={server} id={id} onSignedOut={onSignedOut} />
            <Events events={data.events} hasStacks />
          </VStack>
        </LayoutContent>
      }
    />
  );
}
