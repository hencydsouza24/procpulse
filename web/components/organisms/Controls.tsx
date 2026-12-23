import {useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {DropdownMenu} from '@astryxdesign/core/DropdownMenu';
import HelperDialog from '@/components/organisms/HelperDialog.tsx';
import {useControl, useRecordProfile, useRunAction} from '@/api/mutations.ts';
import type {Process, Result} from '@/api/types.ts';
import {useConfirm} from '@/stores/confirm.ts';

export default function Controls({server, process, hasHelper}: {server: string; process: Process; hasHelper: boolean}) {
  const [isSettingUp, setSettingUp] = useState(false);
  const [busy, setBusy] = useState('');
  const [outcome, setOutcome] = useState<{ok: boolean; message: string}>();
  const ask = useConfirm(s => s.ask);
  const sendControl = useControl();
  const sendAction = useRunAction();
  const sendProfile = useRecordProfile();
  const {id, name} = process;

  const run = async (label: string, work: Promise<Result>) => {
    setBusy(label);
    setOutcome(undefined);
    try {
      const result = await work;
      const detail = typeof result.data === 'string' ? result.data : result.data === undefined ? '' : JSON.stringify(result.data);
      setOutcome({ok: result.ok, message: result.ok ? `${label}: ${result.message || detail || 'done'}` : `${label} failed: ${result.message ?? 'PM2 refused'}`});
    } catch (e) {
      setOutcome({ok: false, message: (e as Error).message});
    }
    setBusy('');
  };
  const control = (label: string, action: string) => run(label, sendControl.mutateAsync({server, id, action}));
  const profile = (label: string, type: string) => run(label, sendProfile.mutateAsync({server, id, type}));
  const isBusy = Boolean(busy);

  return (
    <VStack gap={2}>
      <HStack gap={2} wrap="wrap">
        {process.status === 'online' ? (
          <Button label="Restart" variant="primary" isDisabled={isBusy} isLoading={busy === 'Restart'}
            onClick={() => ask({title: `Restart ${name}?`, description: 'It is briefly unavailable while it starts again.', actionLabel: 'Restart', isDestructive: false, onConfirm: () => control('Restart', 'restart')})} />
        ) : (
          <Button label="Start" variant="primary" isDisabled={isBusy} isLoading={busy === 'Start'} onClick={() => control('Start', 'start')} />
        )}
        <Button label="Reload" variant="secondary" isDisabled={isBusy} isLoading={busy === 'Reload'}
          onClick={() => ask({title: `Reload ${name}?`, description: 'Cluster apps reload one instance at a time. Fork apps restart.', actionLabel: 'Reload', isDestructive: false, onConfirm: () => control('Reload', 'reload')})} />
        <Button label="Stop" variant="secondary" isDisabled={isBusy || !hasHelper} isLoading={busy === 'Stop'}
          onClick={() => ask({title: `Stop ${name}?`, description: 'It stays down until someone starts it.', actionLabel: 'Stop', onConfirm: () => control('Stop', 'stop')})} />
        {process.actions.length > 0 && (
          <DropdownMenu
            button={{label: 'Run action', variant: 'secondary', isDisabled: isBusy}}
            items={process.actions.map(action => ({
              label: action,
              onClick: () => ask({title: `Run "${action}"?`, description: `This runs inside ${name} on ${server}.`, actionLabel: 'Run', isDestructive: false, onConfirm: () => run(action, sendAction.mutateAsync({server, id, name: action}))}),
            }))}
          />
        )}
        <DropdownMenu
          button={{label: 'More', variant: 'secondary', isDisabled: isBusy}}
          items={[
            {label: 'Record CPU profile', description: '10 seconds', onClick: () => profile('CPU profile', 'cpu')},
            {label: 'Record heap profile', description: '10 seconds', onClick: () => profile('Heap profile', 'heap')},
            {label: 'Reset restart counter', onClick: () => control('Reset counters', 'reset')},
            {type: 'divider'},
            {label: 'Delete from PM2', variant: 'destructive', isDisabled: !hasHelper, onClick: () => ask({title: `Delete ${name}?`, description: 'It stops and leaves the PM2 list. You can only add it back on the server.', actionLabel: 'Delete', onConfirm: () => control('Delete', 'delete')})},
          ]}
        />
      </HStack>
      {!hasHelper && <Banner status="info" title="Stop, delete and PM2 settings need the Procpulse helper on this server." endContent={<Button label="Set up helper" size="sm" variant="secondary" onClick={() => setSettingUp(true)} />} />}
      {isSettingUp && <HelperDialog server={server} onClose={() => setSettingUp(false)} />}
      {busy.endsWith('profile') && <Banner status="info" title={`Recording ${busy}, about 10 seconds. It will be listed under Errors and profiles.`} />}
      {outcome && <Banner status={outcome.ok ? 'success' : 'error'} title={outcome.message} />}
    </VStack>
  );
}
