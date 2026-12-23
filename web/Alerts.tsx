import {useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import Page from './Page.tsx';
import Empty from './Empty.tsx';
import RuleForm, {ACTIONS, OPERATORS, TYPES, UNITS, isCompared, needsThreshold} from './RuleForm.tsx';
import CheckForm from './CheckForm.tsx';
import RangeControl from './RangeControl.tsx';
import {Chart} from './Chart.tsx';
import {useConfirm} from './useConfirm.tsx';
import {usePoll} from './usePoll.ts';
import {send} from './api.ts';
import type {Server} from './format.ts';

type Notified = {id: number; name: string; hasWebhook: boolean; email: string};
type Rule = Notified & {type: string; operator: string; threshold: number; metric?: string; servers: string[]; processes: string[]; action: string};
type Check = Notified & {
  target: string; interval: number; paused: boolean; uptime: number | null; sslExpires?: number;
  last?: {at: number; ok: boolean; detail: string; latency: number};
};

const DAY = 86_400_000;
const channels = (n: Notified) => [n.hasWebhook && 'Webhook', n.email].filter(Boolean).join(', ');
const condition = (r: Rule) =>
  [r.metric || TYPES[r.type], isCompared(r.type) && OPERATORS[r.operator], needsThreshold(r.type) && r.threshold, UNITS[r.type]].filter(v => v !== false && v !== undefined).join(' ');
const scope = (r: Rule) =>
  [r.type !== 'server-offline' && (r.processes.join(', ') || 'All apps'), r.servers.length ? `on ${r.servers.join(', ')}` : 'on all servers'].filter(Boolean).join(' ');

function Latency({check, onClose, onSignedOut}: {check: Check; onClose: () => void; onSignedOut: () => void}) {
  const [range, setRange] = useState('24h');
  const {data} = usePoll<{points: {at: number; latency: number; ok: number}[]}>(`/api/check?id=${check.id}&range=${range}`, onSignedOut, 10_000);
  const points = data?.points ?? [];
  const failed = points.filter(p => !p.ok);
  return (
    <Dialog isOpen onOpenChange={onClose} width={720} padding={4}>
      <VStack gap={4}>
        <DialogHeader title={check.name} subtitle={check.target} onOpenChange={onClose} />
        <RangeControl value={range} onChange={setRange} />
        <Chart title="Answer time" points={points.map(p => ({at: p.at, value: p.latency}))} format={v => `${v} ms`} />
        <Text color="secondary">{failed.length ? `Last failure: ${new Date(failed.at(-1)!.at).toLocaleString()}` : 'No failures in this range.'}</Text>
      </VStack>
    </Dialog>
  );
}

export default function Alerts({isAdmin, onSignedOut}: {isAdmin: boolean; onSignedOut: () => void}) {
  const {data: rules, error} = usePoll<Rule[]>('/api/alerts', onSignedOut);
  const {data: checks} = usePoll<Check[]>('/api/checks', onSignedOut);
  const {data: servers} = usePoll<Server[]>('/api/servers', onSignedOut, 10_000);
  const {data: available} = usePoll<{email: boolean}>('/api/channels', onSignedOut, 60_000);
  const [open, setOpen] = useState<'rule' | 'check'>();
  const [shown, setShown] = useState<Check>();
  const [failure, setFailure] = useState('');
  const {ask, dialog} = useConfirm();

  const run = (change: Promise<unknown>) => {
    setFailure('');
    return change.catch(e => setFailure(e.message));
  };
  const remove = (path: string, item: {id: number; name: string}) => (
    <Button label="Delete" size="sm" variant="secondary" onClick={() => ask({title: `Delete "${item.name}"?`, description: 'It stops watching and sends nothing more.', actionLabel: 'Delete', onConfirm: () => run(send('DELETE', path, {id: item.id}))})} />
  );

  const ruleColumns: TableColumn<Rule>[] = [
    {key: 'name', header: 'Name', width: proportional(1, {minWidth: 120})},
    {key: 'type', header: 'When', width: proportional(2, {minWidth: 180}), renderCell: r => <Text>{condition(r)}</Text>},
    {key: 'servers', header: 'Watches', width: proportional(2, {minWidth: 160}), renderCell: r => <Text>{scope(r)}</Text>},
    {key: 'action', header: 'Then', width: proportional(2, {minWidth: 160}), renderCell: r => <Text>{[channels(r), ACTIONS[r.action]].filter(Boolean).join(', ')}</Text>},
    ...(isAdmin ? [{key: 'actions', header: '', align: 'end' as const, width: pixel(110), renderCell: (r: Rule) => remove('/api/alerts', r)}] : []),
  ];
  const checkColumns: TableColumn<Check>[] = [
    {key: 'name', header: 'Name', width: proportional(2, {minWidth: 180}), renderCell: c => (
      <VStack gap={0}>
        <Text>{c.name}</Text>
        <Text type="supporting" color="secondary">{c.target}</Text>
      </VStack>
    )},
    {key: 'last', header: 'Now', width: proportional(1, {minWidth: 150}), renderCell: c =>
      c.paused ? <Badge label="Paused" /> : !c.last ? <Text color="secondary">Waiting</Text> : <Badge variant={c.last.ok ? 'success' : 'error'} label={c.last.ok ? 'Up' : `Down: ${c.last.detail}`} />},
    {key: 'latency', header: 'Answer time', width: pixel(130), renderCell: c => <Button label={c.last ? `${c.last.latency} ms` : 'History'} size="sm" variant="ghost" onClick={() => setShown(c)} />},
    {key: 'uptime', header: 'Up, 24h', width: pixel(100), renderCell: c => <Text>{c.uptime === null ? '-' : `${(Math.floor(c.uptime * 10000) / 100).toFixed(2)}%`}</Text>},
    {key: 'sslExpires', header: 'Certificate', width: pixel(120), renderCell: c => <Text>{c.sslExpires ? `${Math.floor((c.sslExpires - Date.now()) / DAY)} days left` : '-'}</Text>},
    ...(isAdmin ? [{key: 'actions', header: '', align: 'end' as const, width: pixel(190), renderCell: (c: Check) => (
      <HStack gap={2} hAlign="end">
        <Button label={c.paused ? 'Resume' : 'Pause'} size="sm" variant="secondary" onClick={() => run(send('POST', '/api/checks/pause', {id: c.id, paused: !c.paused}))} />
        {remove('/api/checks', c)}
      </HStack>
    )}] : []),
  ];

  return (
    <Page title="Alerts and uptime" error={failure || error}>
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center">
          <Heading level={2}>Alert rules</Heading>
          {isAdmin && <Button label="Add rule" variant="primary" onClick={() => setOpen('rule')} />}
        </HStack>
        <Table<Rule> data={rules ?? []} columns={ruleColumns} idKey="id" emptyState={<Empty isLoading={!rules} title="No alert rules yet" description="A good first one: Process not online." />} />
      </VStack>
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center">
          <Heading level={2}>Uptime checks</Heading>
          {isAdmin && <Button label="Add check" variant="primary" onClick={() => setOpen('check')} />}
        </HStack>
        <Table<Check> data={checks ?? []} columns={checkColumns} idKey="id" emptyState={<Empty isLoading={!checks} title="No uptime checks yet" description="Watch a website or port from this server." />} />
      </VStack>
      {open === 'rule' && <RuleForm servers={servers ?? []} hasEmail={Boolean(available?.email)} onClose={() => setOpen(undefined)} />}
      {open === 'check' && <CheckForm hasEmail={Boolean(available?.email)} onClose={() => setOpen(undefined)} />}
      {shown && <Latency check={shown} onClose={() => setShown(undefined)} onSignedOut={onSignedOut} />}
      {dialog}
    </Page>
  );
}
