import {useState, type FormEvent} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import Page from './Page.tsx';
import Empty from './Empty.tsx';
import HelperDialog from './HelperDialog.tsx';
import {HelperStep, LinkStep} from './SetupSteps.tsx';
import {useConfirm} from './useConfirm.tsx';
import {usePoll} from './usePoll.ts';
import {send} from './api.ts';
import type {Server} from './format.ts';

type Key = {publicKey: string; label: string; at: number; server: string | null};
type Created = {publicKey: string; secretKey: string; label: string};

export default function Servers({onSignedOut}: {onSignedOut: () => void}) {
  const {data: keys, error} = usePoll<Key[]>('/api/keys', onSignedOut);
  const {data: servers} = usePoll<Server[]>('/api/servers', onSignedOut);
  const [label, setLabel] = useState('');
  const [created, setCreated] = useState<Created>();
  const [helperFor, setHelperFor] = useState<{name: string; isUpdate: boolean}>();
  const [failure, setFailure] = useState('');
  const {ask, dialog} = useConfirm();

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setFailure('');
    try {
      setCreated(await send('POST', '/api/keys', {label}));
      setLabel('');
    } catch (e) {
      setFailure((e as Error).message);
    }
  };
  const revoke = (key: Key) =>
    ask({title: `Revoke "${key.label}"?`, description: 'Servers using it are disconnected.', actionLabel: 'Revoke', onConfirm: () => send('DELETE', '/api/keys', {publicKey: key.publicKey}).catch(e => setFailure(e.message))});

  // A key learns its server's name the first time it is used.
  const linked = servers?.find(s => s.online && s.name === keys?.find(k => k.publicKey === created?.publicKey)?.server);

  const serverColumns: TableColumn<Server>[] = [
    {key: 'name', header: 'Name', width: proportional(1, {minWidth: 130})},
    {key: 'online', header: 'PM2', width: pixel(130), renderCell: s => <Badge variant={s.online ? 'success' : 'error'} label={s.online ? 'Connected' : 'Offline'} />},
    {key: 'hasHelper', header: 'Helper', width: proportional(1, {minWidth: 240}), renderCell: s => (
      <HStack gap={2} vAlign="center">
        <Badge variant={!s.hasHelper ? 'neutral' : s.helperOutdated ? 'warning' : 'success'} label={!s.hasHelper ? 'Not connected' : s.helperOutdated ? 'Out of date' : 'Connected'} />
        {(!s.hasHelper || s.helperOutdated) && <Button label={s.hasHelper ? 'Update' : 'Set up'} size="sm" variant="secondary" onClick={() => setHelperFor({name: s.name, isUpdate: s.hasHelper})} />}
      </HStack>
    )},
    {key: 'server', header: 'Versions', width: proportional(1, {minWidth: 170}), renderCell: s => <Text color="secondary">PM2 {s.server.pm2Version ?? '-'}, Node {s.server.nodeVersion ?? '-'}</Text>},
  ];
  const keyColumns: TableColumn<Key>[] = [
    {key: 'label', header: 'Name', width: proportional(1, {minWidth: 120})},
    {key: 'server', header: 'Used by', width: proportional(1, {minWidth: 120}), renderCell: key => <Text>{key.server ?? 'Not used yet'}</Text>},
    {key: 'publicKey', header: 'Public key', width: proportional(1, {minWidth: 150})},
    {key: 'at', header: 'Created', width: pixel(190), renderCell: key => <Text>{new Date(key.at).toLocaleString()}</Text>},
    {key: 'actions', header: '', align: 'end', width: pixel(110), renderCell: key => <Button label="Revoke" size="sm" variant="secondary" onClick={() => revoke(key)} />},
  ];

  return (
    <Page title="Servers" error={failure || error}>
      <VStack gap={3}>
        <Heading level={2}>Add a server</Heading>
        <form onSubmit={create}>
          <HStack gap={3} vAlign="end">
            <TextInput label="Server name" value={label} onChange={setLabel} placeholder="web-1" />
            <Button label="Create key" type="submit" variant="primary" />
          </HStack>
        </form>
        {created && (
          <Card>
            <VStack gap={5}>
              {!linked && <Banner status="warning" title="Copy the first command now. The secret in it is not shown again." />}
              <LinkStep isDone={Boolean(linked)} command={`pm2 link ${created.secretKey} ${created.publicKey} ${created.label.replace(/[^\w.-]/g, '-')} --info-node ${location.origin}`} />
              <HelperStep title="2. Add the helper (recommended)" isDone={Boolean(linked?.hasHelper && !linked.helperOutdated)} />
              <HStack gap={2} hAlign="end">
                <Button label={linked ? 'Done' : 'Close'} variant={linked ? 'primary' : 'secondary'} onClick={() => setCreated(undefined)} />
              </HStack>
            </VStack>
          </Card>
        )}
      </VStack>
      <VStack gap={3}>
        <Heading level={2}>Connected servers</Heading>
        <Table<Server> data={servers ?? []} columns={serverColumns} idKey="name" emptyState={<Empty isLoading={!servers} title="No server connected yet" description="Name one above, then run the two commands it gives you." />} />
      </VStack>
      <VStack gap={3}>
        <Heading level={2}>Keys</Heading>
        <Text color="secondary">One per server, so you can cut off one without touching the others.</Text>
        <Table<Key> data={keys ?? []} columns={keyColumns} idKey="publicKey" emptyState={<Empty isLoading={!keys} title="No keys yet" description="Adding a server creates one." />} />
      </VStack>
      {helperFor && <HelperDialog server={helperFor.name} isUpdate={helperFor.isUpdate} onSignedOut={onSignedOut} onClose={() => setHelperFor(undefined)} />}
      {dialog}
    </Page>
  );
}
