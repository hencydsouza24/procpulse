import {Badge} from '@astryxdesign/core/Badge';
import {HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import Empty from '@/components/atoms/Empty.tsx';
import type {Rule} from '@/api/types.ts';
import {ACTIONS, describeCondition, describeScope} from '@/lib/rules.ts';

const columns: TableColumn<Rule>[] = [
  {key: 'name', header: 'Name', width: proportional(1, {minWidth: 140}), renderCell: r => (
    <HStack gap={2} vAlign="center">
      <Text>{r.name}</Text>
      {r.paused ? <Badge label="Paused" /> : null}
    </HStack>
  )},
  {key: 'type', header: 'When', width: proportional(2, {minWidth: 180}), renderCell: r => <Text>{describeCondition(r)}</Text>},
  {key: 'servers', header: 'Watches', width: proportional(2, {minWidth: 160}), renderCell: r => <Text>{describeScope(r)}</Text>},
  {key: 'action', header: 'Then', width: proportional(2, {minWidth: 160}), renderCell: r => (
    <Text>{[r.hasWebhook && 'Webhook', r.email, r.hasPagerduty && 'PagerDuty', ACTIONS[r.action]].filter(Boolean).join(', ')}</Text>
  )},
];

export default function RulesTable({rules, renderActions}: {rules?: Rule[]; renderActions?: (rule: Rule) => React.ReactNode}) {
  return (
    <Table<Rule> data={rules ?? []} idKey="id"
      columns={renderActions ? [...columns, {key: 'actions', header: '', align: 'end', width: pixel(160), renderCell: renderActions}] : columns}
      emptyState={<Empty isLoading={!rules} title="No alert rules yet" description="A good first one: Process not online." />} />
  );
}
