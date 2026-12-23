import {useState} from 'react';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {TextInput} from '@astryxdesign/core/TextInput';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Selector} from '@astryxdesign/core/Selector';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import ChannelFields, {initialChannel, toChannel} from '@/components/molecules/ChannelFields.tsx';
import FormDialog from '@/components/molecules/FormDialog.tsx';
import {useServers} from '@/api/queries.ts';
import {useSaveRule} from '@/api/mutations.ts';
import type {Rule} from '@/api/types.ts';
import {ACTIONS, OPERATORS, TYPES, UNITS, isCompared, needsThreshold, toOptions} from '@/lib/rules.ts';

const unique = (names: string[]) => [...new Set(names)].sort();

export default function RuleForm({existing, onClose}: {existing?: Rule; onClose: () => void}) {
  const {data: servers = []} = useServers();
  const save = useSaveRule();
  const [rule, setRule] = useState({
    name: existing?.name ?? '', type: existing?.type ?? 'process-down', operator: existing?.operator ?? 'above',
    threshold: existing?.threshold ?? (null as number | null), metric: existing?.metric ?? '', hold: existing?.hold ?? 0, cooldown: existing?.cooldown ?? 300,
    servers: existing?.servers ?? [], processes: existing?.processes ?? [], action: existing?.action ?? '',
  });
  const [channel, setChannel] = useState(() => initialChannel(existing));
  const processes = servers.flatMap(s => s.processes);
  // What the rule already names stays selectable while its server is offline.
  const serverNames = unique([...rule.servers, ...servers.map(s => s.name)]);
  const appNames = unique([...rule.processes, ...processes.map(p => p.name)]);
  const metrics = unique([...(rule.metric ? [rule.metric] : []), ...processes.flatMap(p => Object.keys(p.metrics))]);
  const hasProcess = rule.type !== 'server-offline';

  const submit = async () => {
    // An empty threshold would mean 0, which every process is above.
    if (needsThreshold(rule.type) && rule.threshold === null) throw new Error('Enter a threshold for this rule.');
    await save.mutateAsync({
      id: existing?.id, ...rule, ...toChannel(channel, existing), threshold: rule.threshold ?? 0,
      ...(!hasProcess && {processes: [], action: ''}), ...(rule.type === 'exception' && {hold: 0}),
    });
  };

  return (
    <FormDialog title={existing ? 'Edit alert rule' : 'New alert rule'} submitLabel={existing ? 'Save rule' : 'Add rule'} onSubmit={submit} onClose={onClose}>
      <FormLayout>
        <TextInput label="Name" value={rule.name} onChange={name => setRule({...rule, name})} />
        <Selector label="When" options={toOptions(TYPES)} value={rule.type} onChange={type => setRule({...rule, type: type ?? 'process-down'})} />
        {rule.type === 'metric' && (
          <Selector label="Metric" options={metrics} placeholder={metrics.length ? 'Choose a metric' : 'No app reports one yet'} value={rule.metric} onChange={metric => setRule({...rule, metric: metric ?? ''})} />
        )}
        {needsThreshold(rule.type) && (
          <FormLayout direction="horizontal">
            {isCompared(rule.type) && <Selector label="Is" options={toOptions(OPERATORS)} value={rule.operator} onChange={operator => setRule({...rule, operator: operator ?? 'above'})} />}
            <NumberInput label="Threshold" min={0} units={UNITS[rule.type]?.trim()} value={rule.threshold} onChange={threshold => setRule({...rule, threshold})} />
          </FormLayout>
        )}
        <FormLayout direction="horizontal">
          <MultiSelector label="Servers" placeholder="All servers" options={serverNames} value={rule.servers} onChange={value => setRule({...rule, servers: value})} />
          {hasProcess && <MultiSelector label="Apps" placeholder="All apps" hasSearch options={appNames} value={rule.processes} onChange={value => setRule({...rule, processes: value})} />}
        </FormLayout>
        <FormLayout direction="horizontal">
          {rule.type !== 'exception' && <NumberInput label="Only after it lasts" min={0} units="seconds" value={rule.hold} onChange={hold => setRule({...rule, hold: hold ?? 0})} />}
          <NumberInput label="Wait before alerting again" min={rule.action ? 60 : 0} units="seconds" value={rule.cooldown} onChange={cooldown => setRule({...rule, cooldown: cooldown ?? 300})} />
        </FormLayout>
        {hasProcess && <Selector label="Also do" options={[{value: '', label: 'Nothing, only send a message'}, ...toOptions(ACTIONS)]} value={rule.action} onChange={action => setRule({...rule, action: action ?? ''})} />}
      </FormLayout>
      <ChannelFields value={channel} onChange={setChannel} existing={existing} />
    </FormDialog>
  );
}
