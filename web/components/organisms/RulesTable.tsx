import {Badge} from '@astryxdesign/core/Badge';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import Empty from '@/components/atoms/Empty.tsx';
import type {Rule} from '@/api/types.ts';
import {ACTIONS, describeCondition, describeScope} from '@/lib/rules.ts';

const columns: TableColumn<Rule>[] = [
  {key: 'name', header: 'Name', width: proportional(1, {minWidth: 150}), renderCell: r => (
    <HStack gap={2} vAlign="center">
      <Text>{r.name}</Text>
      {r.paused ? <Badge label="Paused" /> : null}
    </HStack>
  )},
  {key: 'type', header: 'When', width: proportional(1, {minWidth: 150}), renderCell: r => <Text>{describeCondition(r)}</Text>},
  {key: 'servers', header: 'Watches', width: proportional(1, {minWidth: 150}), renderCell: r => <Text>{describeScope(r)}</Text>},
  {key: 'action', header: 'Then', width: proportional(1, {minWidth: 150}), renderCell: r => (
    <Text>{[r.hasWebhook && 'Webhook', r.email, r.hasPagerduty && 'PagerDuty', ACTIONS[r.action]].filter(Boolean).join(', ')}</Text>
  )},
];

const NARROW: TableColumn<Rule>[] = [
  {key: 'name', header: 'Rule', width: proportional(1), renderCell: r => (
    <VStack gap={0}>
      <Text>{r.name}{r.paused ? ' (paused)' : ''}</Text>
      <Text type="supporting" color="secondary">{describeCondition(r)} · {describeScope(r)}</Text>
    </VStack>
  )},
];

export default function RulesTable({rules, renderActions}: {rules?: Rule[]; renderActions?: (rule: Rule) => React.ReactNode}) {
  const shown = useMediaQuery('(max-width: 900px)') ? NARROW : columns;
  return (
    <Table<Rule> data={rules ?? []} idKey="id"
      columns={renderActions ? [...shown, {key: 'actions', header: '', align: 'end', width: pixel(185), renderCell: renderActions}] : shown}
      emptyState={<Empty isLoading={!rules} title="No alert rules yet" description="A good first one: Process not online." />} />
  );
}
