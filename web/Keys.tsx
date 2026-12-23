import {useState, type FormEvent} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Table, type TableColumn} from '@astryxdesign/core/Table';
import Page from './Page.tsx';
import {usePoll} from './usePoll.ts';
import {send} from './api.ts';

type Key = {publicKey: string; label: string; at: number};

export default function Keys({onSignedOut}: {onSignedOut: () => void}) {
  const {data: keys = [], error} = usePoll<Key[]>('/api/keys', onSignedOut);
  const [label, setLabel] = useState('');
  const [created, setCreated] = useState<{publicKey: string; secretKey: string; label: string}>();
  const [failure, setFailure] = useState('');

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
  const revoke = async (key: Key) => {
    if (!confirm(`Revoke "${key.label}"? Servers using it are disconnected.`)) return;
    await send('DELETE', '/api/keys', {publicKey: key.publicKey}).catch(e => setFailure(e.message));
  };
  const columns: TableColumn<Key>[] = [
    {key: 'label', header: 'Name'},
    {key: 'publicKey', header: 'Public key'},
    {key: 'at', header: 'Created', renderCell: key => <Text>{new Date(key.at).toLocaleString()}</Text>},
    {key: 'actions', header: '', align: 'end', renderCell: key => <Button label="Revoke" variant="ghost" onClick={() => revoke(key)} />},
  ];

  return (
    <Page title="Server keys" error={failure || error}>
      <Text>Create one key per server, so you can cut off one without touching the others.</Text>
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
      <Table<Key> data={keys} columns={columns} idKey="publicKey" />
    </Page>
  );
}