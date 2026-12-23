import {useState} from 'react';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {TextInput} from '@astryxdesign/core/TextInput';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Selector} from '@astryxdesign/core/Selector';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import Channel, {NO_CHANNEL, toChannel} from './Channel.tsx';
import FormDialog from './FormDialog.tsx';
import {send} from './api.ts';
import type {Server} from './format.ts';

export const TYPES: Record<string, string> = {
  'process-down': 'Process not online',
  'server-offline': 'Server offline',
  'restart-loop': 'Restarts in 10 minutes',
  cpu: 'CPU',
  memory: 'Memory',
  exception: 'Exception thrown',
  metric: 'Custom metric',
};
export const OPERATORS: Record<string, string> = {above: 'at or above', below: 'at or below', equal: 'equal to'};
export const ACTIONS: Record<string, string> = {restart: 'Restart the app', reload: 'Reload the app', 'cpu-profile': 'Record a CPU profile', 'heap-profile': 'Record a heap profile'};
export const UNITS: Record<string, string> = {cpu: '%', memory: 'MB'};
export const isCompared = (type: string) => ['cpu', 'memory', 'metric'].includes(type);
export const needsThreshold = (type: string) => isCompared(type) || type === 'restart-loop';
const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({value, label}));

export default function RuleForm({servers, hasEmail, onClose}: {servers: Server[]; hasEmail: boolean; onClose: () => void}) {
  const [rule, setRule] = useState({name: '', type: 'process-down', operator: 'above', threshold: null as number | null, metric: '', cooldown: 300, servers: [] as string[], processes: [] as string[], action: ''});
  const [channel, setChannel] = useState(NO_CHANNEL);
  const unique = (names: string[]) => [...new Set(names)].sort();
  const processes = servers.flatMap(s => s.processes);
  const metrics = unique(processes.flatMap(p => Object.keys(p.metrics)));
  const hasProcess = rule.type !== 'server-offline';

  const save = () => {
    // An empty threshold would mean 0, which every process is above.
    if (needsThreshold(rule.type) && rule.threshold === null) throw new Error('Enter a threshold for this rule.');
    return send('POST', '/api/alerts', {
      ...rule, ...toChannel(channel), threshold: rule.threshold ?? 0,
      ...(!hasProcess && {processes: [], action: ''}),
    });
  };

  return (
    <FormDialog title="New alert rule" submitLabel="Add rule" onSubmit={async () => save()} onClose={onClose}>
      <FormLayout>
        <TextInput label="Name" value={rule.name} onChange={name => setRule({...rule, name})} />
        <Selector label="When" options={options(TYPES)} value={rule.type} onChange={type => setRule({...rule, type: type ?? 'process-down'})} />
        {rule.type === 'metric' && <Selector label="Metric" options={metrics} placeholder={metrics.length ? 'Choose a metric' : 'No app reports one yet'} value={rule.metric} onChange={metric => setRule({...rule, metric: metric ?? ''})} />}
        {needsThreshold(rule.type) && (
          <FormLayout direction="horizontal">
            {isCompared(rule.type) && <Selector label="Is" options={options(OPERATORS)} value={rule.operator} onChange={operator => setRule({...rule, operator: operator ?? 'above'})} />}
            <NumberInput label="Threshold" min={0} units={UNITS[rule.type]} value={rule.threshold} onChange={threshold => setRule({...rule, threshold})} />
          </FormLayout>
        )}
        <FormLayout direction="horizontal">
          <MultiSelector label="Servers" placeholder="All servers" options={unique(servers.map(s => s.name))} value={rule.servers} onChange={value => setRule({...rule, servers: value})} />
          {hasProcess && <MultiSelector label="Apps" placeholder="All apps" hasSearch options={unique(processes.map(p => p.name))} value={rule.processes} onChange={value => setRule({...rule, processes: value})} />}
        </FormLayout>
        {hasProcess && <Selector label="Also do" options={[{value: '', label: 'Nothing, only send a message'}, ...options(ACTIONS)]} value={rule.action} onChange={action => setRule({...rule, action: action ?? ''})} />}
        <NumberInput label="Wait before alerting again" min={rule.action ? 60 : 0} units="seconds" value={rule.cooldown} onChange={cooldown => setRule({...rule, cooldown: cooldown ?? 300})} />
      </FormLayout>
      <Channel value={channel} onChange={setChannel} hasEmail={hasEmail} />
    </FormDialog>
  );
}
