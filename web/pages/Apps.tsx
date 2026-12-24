import {HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Link} from '@astryxdesign/core/Link';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import Empty from '@/components/atoms/Empty.tsx';
import Page from '@/components/templates/Page.tsx';
import {errorOf} from '@/api/client.ts';
import {useApps} from '@/api/queries.ts';
import type {App} from '@/api/types.ts';
import {appHref, bytes, processHref, versionLabel} from '@/lib/format.ts';

const number = (value: number | undefined, unit = '') => <Text hasTabularNumbers>{value === undefined ? '-' : `${(Math.round(value * 10) / 10).toLocaleString()}${unit}`}</Text>;
const errors = (period: keyof App['errors'], header: string): TableColumn<App> => ({
  key: period, header, align: 'end', width: pixel(88),
  renderCell: app => app.errors[period] ? <Link href="/errors">{app.errors[period].toLocaleString()}</Link> : <Text color="secondary">0</Text>,
});

const COLUMNS: TableColumn<App>[] = [
  {key: 'name', header: 'App', width: proportional(1, {minWidth: 130}), renderCell: app => <Link href={appHref(app.name)}>{app.name}</Link>},
  {key: 'instances', header: 'Instances', width: proportional(1, {minWidth: 100}), renderCell: app => (
    <HStack gap={2} wrap="wrap">
      {app.instances.map(i => (
        <Link key={`${i.server}/${i.id}`} href={processHref(i.server, i.id)} aria-label={`${i.server} #${i.id}, ${i.status}`}>
          <StatusDot variant={i.status === 'online' ? 'success' : 'error'} label={`${i.server} #${i.id}: ${i.status}`} />
        </Link>
      ))}
    </HStack>
  )},
  errors('hour', 'Errors 1h'),
  errors('day', 'Errors 24h'),
  errors('week', 'Errors 7d'),
  {key: 'latency', header: 'Answer time', align: 'end', width: pixel(102), renderCell: app => number(app.latency, ' ms')},
  {key: 'requests', header: 'Requests/min', align: 'end', width: pixel(115), renderCell: app => number(app.requests)},
  {key: 'eventLoop', header: 'Loop delay', align: 'end', width: pixel(92), renderCell: app => number(app.eventLoop, ' ms')},
  {key: 'cpu', header: 'CPU', align: 'end', width: pixel(68), renderCell: app => number(app.cpu, '%')},
  {key: 'memory', header: 'Memory', align: 'end', width: pixel(82), renderCell: app => <Text hasTabularNumbers>{bytes(app.memory)}</Text>},
  {key: 'versions', header: 'Version', width: proportional(1, {minWidth: 130}), renderCell: app => <Text color="secondary">{app.versions.map(versionLabel).join(', ') || '-'}</Text>},
];
const NARROW = COLUMNS.filter(c => ['name', 'instances', 'day'].includes(c.key));
// The rest is on the app's own page.
const MEDIUM = COLUMNS.filter(c => !['week', 'eventLoop', 'versions'].includes(c.key));

export default function Apps() {
  const query = useApps();
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const isMedium = useMediaQuery('(max-width: 1380px)');
  return (
    <Page title="Apps" error={errorOf(query)} intro="Processes with the same name count as one app, on any server. Answer time and requests need @pm2/io in the app.">
      <Table<App> data={query.data ?? []} columns={isNarrow ? NARROW : isMedium ? MEDIUM : COLUMNS} idKey="name" density="compact" dividers="rows" hasHover
        emptyState={<Empty isLoading={!query.data} title="No apps yet" description="They appear once a server connects." />} />
    </Page>
  );
}
