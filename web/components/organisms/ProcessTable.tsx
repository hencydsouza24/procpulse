import {HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Link} from '@astryxdesign/core/Link';
import {Button} from '@astryxdesign/core/Button';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import Empty from '@/components/atoms/Empty.tsx';
import LiveStatus from '@/components/atoms/LiveStatus.tsx';
import Sparkline from '@/components/atoms/Sparkline.tsx';
import type {Server} from '@/api/types.ts';
import {bytes, processHref, uptime} from '@/lib/format.ts';

export type ProcessRow = Server['processes'][number] & {key: string; server: string; state: string};

const COLUMNS: TableColumn<ProcessRow>[] = [
  {key: 'name', header: 'Process', width: proportional(2, {minWidth: 110}), renderCell: row => <Link href={processHref(row.server, row.id)}>{row.name}</Link>},
  {key: 'server', header: 'Server', width: pixel(90)},
  {key: 'state', header: 'Status', width: pixel(100), renderCell: row => (
    <HStack gap={2} vAlign="center">
      <LiveStatus variant={row.state === 'online' ? 'success' : 'error'} label={row.state} />
      <Text>{row.state}</Text>
    </HStack>
  )},
  {key: 'cpu', header: 'CPU', align: 'end', width: pixel(70), renderCell: row => <Text>{row.cpu}%</Text>},
  {key: 'recentCpu', header: 'CPU trend', width: pixel(100), renderCell: row => <Sparkline values={row.recentCpu} label={`CPU trend of ${row.name}`} />},
  {key: 'memory', header: 'Memory', align: 'end', width: pixel(90), renderCell: row => <Text>{bytes(row.memory)}</Text>},
  {key: 'recentMemory', header: 'Memory trend', width: pixel(125), renderCell: row => <Sparkline values={row.recentMemory} label={`Memory trend of ${row.name}`} />},
  {key: 'restarts', header: 'Restarts', align: 'end', width: pixel(90)},
  {key: 'uptime', header: 'Uptime', align: 'end', width: pixel(95), renderCell: row => <Text>{uptime(row)}</Text>},
];
const NARROW = COLUMNS.filter(c => ['name', 'state', 'cpu', 'memory'].includes(c.key));

export default function ProcessTable({rows, isLoading, isNarrow, isAdmin}: {rows: ProcessRow[]; isLoading: boolean; isNarrow: boolean; isAdmin: boolean}) {
  const open: TableColumn<ProcessRow> = {
    key: 'manage', header: '', align: 'end', width: pixel(110),
    renderCell: row => <Button label={isAdmin ? 'Manage' : 'Details'} size="sm" variant="secondary" href={processHref(row.server, row.id)} />,
  };
  return (
    <Table<ProcessRow> data={rows} columns={[...(isNarrow ? NARROW : COLUMNS), open]} idKey="key" density="compact" dividers="rows" hasHover
      emptyState={<Empty isLoading={isLoading} title="No processes yet" description="They appear once a server connects." />} />
  );
}
