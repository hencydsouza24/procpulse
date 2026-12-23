import {useState, type FormEvent} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import Page from './Page.tsx';
import Empty from './Empty.tsx';
import {useConfirm} from './useConfirm.tsx';
import {usePoll} from './usePoll.ts';
import {send} from './api.ts';

type Key = {publicKey: string; label: string; at: number};

export default function Keys({onSignedOut}: {onSignedOut: () => void}) {
  const {data: keys, error} = usePoll<Key[]>('/api/keys', onSignedOut);
  const [label, setLabel] = useState('');
  const [created, setCreated] = useState<{publicKey: string; secretKey: string; label: string}>();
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
  const columns: TableColumn<Key>[] = [
    {key: 'label', header: 'Name', width: proportional(1, {minWidth: 120})},
    {key: 'publicKey', header: 'Public key', width: proportional(2, {minWidth: 180})},
    {key: 'at', header: 'Created', width: pixel(190), renderCell: key => <Text>{new Date(key.at).toLocaleString()}</Text>},
    {key: 'actions', header: '', align: 'end', width: pixel(110), renderCell: key => <Button label="Revoke" size="sm" variant="secondary" onClick={() => revoke(key)} />},
  ];

  return (
    <Page title="Server keys" error={failure || error} intro="Create one key per server, so you can cut off one without touching the others.">
      <form onSubmit={create}>
        <HStack gap={3} vAlign="end">
          <TextInput label="Name" value={label} onChange={setLabel} placeholder="web-1" />
          <Button label="Create key" type="submit" variant="primary" />
        </HStack>
      </form>
      {created && (
        <VStack gap={3}>
          <Banner status="warning" title="Copy this now. The secret is not shown again." />
          <Text>On the server running PM2, connect with:</Text>
          <CodeBlock language="bash" isWrapped width="100%" code={`pm2 link ${created.secretKey} ${created.publicKey} ${created.label.replace(/[^\w.-]/g, '-')} --info-node ${location.origin}`} />
          <Text>Then, for stop, delete and host CPU and disk, add the helper (Node 22 or newer):</Text>
          <CodeBlock language="bash" isWrapped width="100%" code={`curl -fsSLO ${location.origin}/helper.mjs && pm2 start helper.mjs --name procpulse-helper`} />
        </VStack>
      )}
      <Table<Key> data={keys ?? []} columns={columns} idKey="publicKey" emptyState={<Empty isLoading={!keys} title="No keys yet" description="Create one above to connect your first server." />} />
      {dialog}
    </Page>
  );
}