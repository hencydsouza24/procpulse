import {useState, type FormEvent} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text, Heading} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Button} from '@astryxdesign/core/Button';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import Page from './Page.tsx';
import Empty from './Empty.tsx';
import {useConfirm} from './useConfirm.tsx';
import {usePoll} from './usePoll.ts';
import {send} from './api.ts';

type Rule = {id: number; name: string; type: string; threshold: number; cooldown: number; metric?: string};
type Check = {id: number; name: string; kind: string; target: string; interval: number; timeout: number};

const TYPES: Record<string, string> = {
  'process-down': 'Process not online',
  'server-offline': 'Server offline',
  'restart-loop': 'Restarts in 10 minutes',
  cpu: 'CPU at or above',
  memory: 'Memory at or above',
  exception: 'Exception thrown',
  metric: 'Custom metric at or above',
};
const UNITS: Record<string, string> = {cpu: '%', memory: 'MB'};
const needsThreshold = (type: string) => !['process-down', 'server-offline', 'exception'].includes(type);

export default function Alerts({isAdmin, onSignedOut}: {isAdmin: boolean; onSignedOut: () => void}) {
  const {data: rules, error} = usePoll<Rule[]>('/api/alerts', onSignedOut);
  const {data: checks} = usePoll<Check[]>('/api/checks', onSignedOut);
  const [rule, setRule] = useState({name: '', type: 'process-down', threshold: null as number | null, metric: '', webhook: ''});
  const [check, setCheck] = useState({name: '', kind: 'http', target: '', interval: 60, webhook: ''});
  const [failure, setFailure] = useState('');
  const {ask, dialog} = useConfirm();

  const run = async (change: Promise<unknown>) => {
    setFailure('');
    return change.then(() => true).catch(e => (setFailure(e.message), false));
  };
  const addRule = async (event: FormEvent) => {
    event.preventDefault();
    // An empty threshold would mean 0, which every process is above.
    if (needsThreshold(rule.type) && rule.threshold === null) return setFailure('Enter a threshold for this rule.');
    if (await run(send('POST', '/api/alerts', {...rule, threshold: rule.threshold ?? 0}))) setRule({...rule, name: ''});
  };
  const addCheck = async (event: FormEvent) => {
    event.preventDefault();
    if (await run(send('POST', '/api/checks', check))) setCheck({...check, name: '', target: ''});
  };
  const remove = (path: string, item: {id: number; name: string}) => (
    <Button label="Delete" size="sm" variant="secondary" onClick={() => ask({title: `Delete "${item.name}"?`, description: 'It stops watching and sends nothing more.', actionLabel: 'Delete', onConfirm: () => run(send('DELETE', path, {id: item.id}))})} />
  );

  const ruleColumns: TableColumn<Rule>[] = [
    {key: 'name', header: 'Name', width: proportional(1, {minWidth: 120})},
    {key: 'type', header: 'When', width: proportional(2, {minWidth: 180}), renderCell: r => <Text>{r.metric ? `${r.metric} at or above` : TYPES[r.type]}{needsThreshold(r.type) ? ` ${r.threshold}${UNITS[r.type] ? ` ${UNITS[r.type]}` : ''}` : ''}</Text>},
    ...(isAdmin ? [{key: 'actions', header: '', align: 'end' as const, width: pixel(110), renderCell: (r: Rule) => remove('/api/alerts', r)}] : []),
  ];
  const checkColumns: TableColumn<Check>[] = [
    {key: 'name', header: 'Name', width: proportional(1, {minWidth: 120})},
    {key: 'target', header: 'Address', width: proportional(2, {minWidth: 180})},
    {key: 'interval', header: 'Every', width: pixel(80), renderCell: c => <Text>{c.interval}s</Text>},
    ...(isAdmin ? [{key: 'actions', header: '', align: 'end' as const, width: pixel(110), renderCell: (c: Check) => remove('/api/checks', c)}] : []),
  ];

  return (
    <Page title="Alerts and uptime" error={failure || error} intro="Alerts are sent to a Slack incoming webhook, or any address that accepts a JSON POST.">
      <VStack gap={3}>
        <Heading level={2}>Alert rules</Heading>
        {isAdmin && (
          <form onSubmit={addRule}>
            <HStack gap={3} vAlign="end" wrap="wrap">
              <TextInput label="Name" value={rule.name} onChange={name => setRule({...rule, name})} />
              <Selector label="When" options={Object.entries(TYPES).map(([value, label]) => ({value, label}))} value={rule.type} onChange={type => setRule({...rule, type: type ?? 'process-down'})} />
              {rule.type === 'metric' && <TextInput label="Metric name" value={rule.metric} onChange={metric => setRule({...rule, metric})} />}
              {needsThreshold(rule.type) && <NumberInput label="Threshold" min={0} units={UNITS[rule.type]} value={rule.threshold} onChange={threshold => setRule({...rule, threshold})} />}
              <TextInput label="Webhook address" type="password" value={rule.webhook} onChange={webhook => setRule({...rule, webhook})} />
              <Button label="Add rule" type="submit" variant="primary" />
            </HStack>
          </form>
        )}
        <Table<Rule> data={rules ?? []} columns={ruleColumns} idKey="id" emptyState={<Empty isLoading={!rules} title="No alert rules yet" description="A good first one: Process not online." />} />
      </VStack>
      <VStack gap={3}>
        <Heading level={2}>Uptime checks</Heading>
        {isAdmin && (
          <form onSubmit={addCheck}>
            <HStack gap={3} vAlign="end" wrap="wrap">
              <TextInput label="Name" value={check.name} onChange={name => setCheck({...check, name})} />
              <Selector label="Kind" options={[{value: 'http', label: 'HTTP'}, {value: 'tcp', label: 'TCP'}]} value={check.kind} onChange={kind => setCheck({...check, kind: kind ?? 'http'})} />
              <TextInput label={check.kind === 'http' ? 'URL' : 'Host and port'} placeholder={check.kind === 'http' ? 'https://example.com/health' : 'db.internal:5432'} value={check.target} onChange={target => setCheck({...check, target})} />
              <NumberInput label="Check every" min={1} units="seconds" value={check.interval} onChange={interval => setCheck({...check, interval})} />
              <TextInput label="Webhook address" type="password" value={check.webhook} onChange={webhook => setCheck({...check, webhook})} />
              <Button label="Add check" type="submit" variant="primary" />
            </HStack>
          </form>
        )}
        <Table<Check> data={checks ?? []} columns={checkColumns} idKey="id" emptyState={<Empty isLoading={!checks} title="No uptime checks yet" description="Watch a website or port from this server." />} />
      </VStack>
      {dialog}
    </Page>
  );
}
