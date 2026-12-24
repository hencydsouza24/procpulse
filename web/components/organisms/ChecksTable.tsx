import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import Empty from '@/components/atoms/Empty.tsx';
import type {Check} from '@/api/types.ts';
import {percentUp} from '@/lib/format.ts';

const DAY = 86_400_000;

function CheckState({check: {paused, last}}: {check: Check}) {
  if (paused) return <Badge label="Paused" />;
  if (!last) return <Text color="secondary">Waiting</Text>;
  return last.ok ? <Badge variant="success" label="Up" /> : <Badge variant="error" label={`Down: ${last.detail}`} />;
}

export default function ChecksTable({checks, onOpen, renderActions}: {checks?: Check[]; onOpen: (check: Check) => void; renderActions?: (check: Check) => React.ReactNode}) {
  const columns: TableColumn<Check>[] = [
    {key: 'name', header: 'Name', width: proportional(2, {minWidth: 180}), renderCell: c => (
      <VStack gap={0}>
        <Text>{c.name}</Text>
        <Text type="supporting" color="secondary">{c.target}{c.isPublic ? ' · on the status page' : ''}</Text>
      </VStack>
    )},
    {key: 'last', header: 'Now', width: proportional(2, {minWidth: 220}), renderCell: c => <CheckState check={c} />},
    {key: 'latency', header: 'Answer time', width: pixel(120), renderCell: c => <Text>{c.last?.ok ? `${c.last.latency} ms` : '-'}</Text>},
    {key: 'uptime', header: 'Up, 24h', width: pixel(100), renderCell: c => <Text>{c.uptime === null ? '-' : percentUp(c.uptime)}</Text>},
    {key: 'sslExpires', header: 'Certificate', width: pixel(120), renderCell: c => <Text>{c.sslExpires ? `${Math.floor((c.sslExpires - Date.now()) / DAY)} days left` : '-'}</Text>},
    {key: 'history', header: '', width: pixel(115), renderCell: c => <Button label="History" size="sm" variant="ghost" onClick={() => onOpen(c)} />},
  ];
  return (
    <Table<Check> data={checks ?? []} idKey="id"
      columns={renderActions ? [...columns, {key: 'actions', header: '', align: 'end', width: pixel(185), renderCell: renderActions}] : columns}
      emptyState={<Empty isLoading={!checks} title="No uptime checks yet" description="Watch a website or port from this server." />} />
  );
}
