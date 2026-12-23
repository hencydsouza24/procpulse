import {Layout, LayoutContent, LayoutPanel} from '@astryxdesign/core/Layout';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Link} from '@astryxdesign/core/Link';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {Sparkline} from './Chart.tsx';
import Events from './Events.tsx';
import Trends from './Trends.tsx';
import Empty from './Empty.tsx';
import {usePoll} from './usePoll.ts';
import {bytes, duration, uptime, processHref, type Server, type MonitorEvent} from './format.ts';

type Row = Server['processes'][number] & {key: string; server: string; state: string};

const columns: TableColumn<Row>[] = [
  {key: 'name', header: 'Process', width: proportional(2, {minWidth: 110}), renderCell: row => <Link href={processHref(row.server, row.id)}>{row.name}</Link>},
  {key: 'server', header: 'Server', width: pixel(90)},
  {
    key: 'state',
    header: 'Status',
    width: pixel(100),
    renderCell: row => (
      <HStack gap={2} vAlign="center">
        <StatusDot variant={row.state === 'online' ? 'success' : 'error'} label={row.state} />
        <Text>{row.state}</Text>
      </HStack>
    ),
  },
  {key: 'cpu', header: 'CPU', align: 'end', width: pixel(70), renderCell: row => <Text>{row.cpu}%</Text>},
  {key: 'recentCpu', header: 'CPU trend', width: pixel(100), renderCell: row => <Sparkline values={row.recentCpu} label={`CPU trend of ${row.name}`} />},
  {key: 'memory', header: 'Memory', align: 'end', width: pixel(90), renderCell: row => <Text>{bytes(row.memory)}</Text>},
  {key: 'recentMemory', header: 'Memory trend', width: pixel(125), renderCell: row => <Sparkline values={row.recentMemory} label={`Memory trend of ${row.name}`} />},
  {key: 'restarts', header: 'Restarts', align: 'end', width: pixel(90)},
  {key: 'uptime', header: 'Uptime', align: 'end', width: pixel(95), renderCell: row => <Text>{uptime(row)}</Text>},
];

function ServerCard({server, columns}: {server: Server; columns: number}) {
  const {load, totalMemory, uptime: up, nodeVersion, pm2Version, platform} = server.server;
  const used = server.processes.reduce((sum, p) => sum + p.memory, 0);
  return (
    <Card>
      <VStack gap={3}>
        <HStack gap={2} vAlign="center">
          <StatusDot variant={server.online ? 'success' : 'error'} label={server.online ? 'online' : 'offline'} />
          <Heading level={2}>{server.name}</Heading>
          {!server.online && <Text color="secondary">offline</Text>}
        </HStack>
        <MetadataList columns={columns}>
          <MetadataListItem label="Load 1/5/15m">{load?.map(n => n.toFixed(2)).join(' · ') ?? '-'}</MetadataListItem>
          <MetadataListItem label="Uptime">{duration(up)}</MetadataListItem>
          <MetadataListItem label="Memory total">{bytes(totalMemory)}</MetadataListItem>
          <MetadataListItem label="Used by apps">{bytes(used)}</MetadataListItem>
          <MetadataListItem label="Processes online">
            {server.processes.filter(p => p.status === 'online').length} of {server.processes.length}
          </MetadataListItem>
          {server.host && (
            <>
              <MetadataListItem label="Server CPU">{server.host.cpu}%</MetadataListItem>
              <MetadataListItem label="Server memory">{bytes(server.host.memoryUsed)} of {bytes(server.host.memoryTotal)}</MetadataListItem>
              <MetadataListItem label="Disk">{bytes(server.host.diskUsed)} of {bytes(server.host.diskTotal)}</MetadataListItem>
            </>
          )}
          <MetadataListItem label="Runtime">{platform} · Node {nodeVersion} · PM2 {pm2Version}</MetadataListItem>
        </MetadataList>
      </VStack>
    </Card>
  );
}

export default function Overview({isAdmin, onSignedOut}: {isAdmin: boolean; onSignedOut: () => void}) {
  const {data, error} = usePoll<Server[]>('/api/servers', onSignedOut);
  const {data: events} = usePoll<MonitorEvent[]>('/api/events', onSignedOut);
  const servers = data ?? [];
  const rows: Row[] = servers.flatMap(server =>
    server.processes.map(p => ({...p, key: `${server.name}:${p.id}`, server: server.name, state: server.online ? p.status : 'server offline'})),
  );
  // Anything that is not running comes first; the rest keeps its order.
  rows.sort((a, b) => Number(a.state === 'online') - Number(b.state === 'online'));
  const online = rows.filter(r => r.state === 'online').length;

  const isNarrow = useMediaQuery('(max-width: 900px)');
  // Beside the side menu, the full table and the events panel only fit together from 1600px.
  const hasPanel = useMediaQuery('(min-width: 1600px)');
  const shown = isNarrow ? columns.filter(c => ['name', 'state', 'cpu', 'memory'].includes(c.key)) : columns;
  const manage: TableColumn<Row> = {
    key: 'manage',
    header: '',
    align: 'end',
    width: pixel(110),
    renderCell: row => <Button label={isAdmin ? 'Manage' : 'Details'} size="sm" variant="secondary" href={processHref(row.server, row.id)} />,
  };

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent role="main" padding={4}>
          <VStack gap={4}>
            <VStack gap={1}>
              <Heading level={1}>Overview</Heading>
              {data && (
                <Text color="secondary">
                  {online === rows.length ? `All ${rows.length} processes online` : `${rows.length - online} of ${rows.length} processes not online`} · {servers.length} {servers.length === 1 ? 'server' : 'servers'}
                </Text>
              )}
            </VStack>
            {error && <Banner status="error" title={error} />}
            {data && !servers.length && <Banner status="info" title="No server connected yet. Create a key under Server keys, then run the command shown there." />}
            {servers.length === 1 ? (
              <ServerCard server={servers[0]} columns={isNarrow ? 2 : 5} />
            ) : (
              <Grid columns={{minWidth: 320}} gap={3}>
                {servers.map(server => <ServerCard key={server.name} server={server} columns={2} />)}
              </Grid>
            )}
            <Table<Row> data={rows} columns={[...shown, manage]} idKey="key" density="compact" dividers="rows" hasHover emptyState={<Empty isLoading={!data} title="No processes yet" description="They appear once a server connects." />} />
            <Trends onSignedOut={onSignedOut} />
            {!hasPanel && <Events events={events} />}
          </VStack>
        </LayoutContent>
      }
      end={
        !hasPanel ? undefined : (
          <LayoutPanel width={340} hasDivider label="Recent events">
            <Events events={events} />
          </LayoutPanel>
        )
      }
    />
  );
}
