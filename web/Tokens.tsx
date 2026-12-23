import {useState, type FormEvent} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Table, type TableColumn} from '@astryxdesign/core/Table';
import Page from './Page.tsx';
import {usePoll} from './usePoll.ts';
import {send} from './api.ts';

type Token = {id: number; name: string; role: string; at: number};

export default function Tokens({onSignedOut}: {onSignedOut: () => void}) {
  const {data: tokens = [], error} = usePoll<Token[]>('/api/tokens', onSignedOut);
  const [name, setName] = useState('');
  const [role, setRole] = useState('viewer');
  const [created, setCreated] = useState('');
  const [failure, setFailure] = useState('');

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setFailure('');
    try {
      setCreated((await send('POST', '/api/tokens', {name, role})).token);
      setName('');
    } catch (e) {
      setFailure((e as Error).message);
    }
  };
  const revoke = async (token: Token) => {
    if (!confirm(`Revoke "${token.name}"?`)) return;
    await send('DELETE', '/api/tokens', {id: token.id}).catch(e => setFailure(e.message));
  };
  const columns: TableColumn<Token>[] = [
    {key: 'name', header: 'Name'},
    {key: 'role', header: 'Role'},
    {key: 'at', header: 'Created', renderCell: t => <Text>{new Date(t.at).toLocaleString()}</Text>},
    {key: 'actions', header: '', align: 'end', renderCell: t => <Button label="Revoke" variant="ghost" onClick={() => revoke(t)} />},
  ];

  return (
    <Page title="Agent access (MCP)" error={failure || error}>
      <Text>Let an AI agent read status, logs and errors. An admin token can also control processes.</Text>
      <form onSubmit={create}>
        <HStack gap={3} vAlign="end" wrap="wrap">
          <TextInput label="Name" value={name} onChange={setName} placeholder="claude" />
          <Selector label="Role" options={['viewer', 'admin']} value={role} onChange={v => setRole(v ?? 'viewer')} />
          <Button label="Create token" type="submit" variant="primary" />
        </HStack>
      </form>
      {created && (
        <VStack gap={3}>
          <Banner status="warning" title="Copy this now. The token is not shown again." />
          <CodeBlock language="bash" isWrapped width="100%" code={`claude mcp add --transport http procpulse ${location.origin}/mcp --header "Authorization: Bearer ${created}"`} />
        </VStack>
      )}
      <Table<Token> data={tokens} columns={columns} idKey="id" />
    </Page>
  );
}
