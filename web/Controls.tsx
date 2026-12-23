import {useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {send} from './api.ts';
import type {Process} from './format.ts';

export default function Controls({server, process, hasHelper}: {server: string; process: Process; hasHelper: boolean}) {
  const [busy, setBusy] = useState('');
  const [outcome, setOutcome] = useState<{ok: boolean; message: string}>();
  const target = {server, id: process.id};

  const run = async (label: string, path: string, body: object, question?: string) => {
    if (question && !confirm(question)) return;
    setBusy(label);
    setOutcome(undefined);
    try {
      const result = await send('POST', path, {...target, ...body});
      const detail = typeof result.data === 'string' ? result.data : result.data === undefined ? '' : JSON.stringify(result.data);
      setOutcome({ok: result.ok, message: result.ok ? `${label}: ${result.message || detail || 'done'}` : `${label} failed: ${result.message ?? 'PM2 refused'}`});
    } catch (e) {
      setOutcome({ok: false, message: (e as Error).message});
    }
    setBusy('');
  };
  const control = (label: string, action: string, question?: string, needsHelper = false) => (
    <Button
      label={label}
      variant={action === 'delete' ? 'destructive' : 'secondary'}
      isDisabled={Boolean(busy) || (needsHelper && !hasHelper)}
      onClick={() => run(label, '/api/control', {action}, question)}
    />
  );
  const stopped = process.status !== 'online';

  return (
    <VStack gap={2}>
      <HStack gap={2} wrap="wrap">
        {stopped ? control('Start', 'start') : control('Restart', 'restart', `Restart ${process.name}?`)}
        {control('Reload', 'reload', `Reload ${process.name}?`)}
        {control('Reset counters', 'reset')}
        {control('Stop', 'stop', `Stop ${process.name}? It stays down until started.`, true)}
        {control('Delete', 'delete', `Delete ${process.name} from PM2? This cannot be undone from here.`, true)}
        <Button label="CPU profile (10s)" variant="ghost" isDisabled={Boolean(busy)} onClick={() => run('CPU profile', '/api/profile', {type: 'cpu'})} />
        <Button label="Heap profile (10s)" variant="ghost" isDisabled={Boolean(busy)} onClick={() => run('Heap profile', '/api/profile', {type: 'heap'})} />
        {process.actions.map(name => (
          <Button key={name} label={name} variant="ghost" isDisabled={Boolean(busy)} onClick={() => run(name, '/api/action', {name}, `Run ${name} on ${process.name}?`)} />
        ))}
      </HStack>
      {!hasHelper && <Banner status="info" title="Stop, delete and PM2 settings need the Procpulse helper on this server. See Server keys for the command." />}
      {outcome && <Banner status={outcome.ok ? 'success' : 'error'} title={outcome.message} />}
    </VStack>
  );
}
