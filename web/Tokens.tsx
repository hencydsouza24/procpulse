import {useState, type FormEvent} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import Page from './Page.tsx';
import Empty from './Empty.tsx';
import {useConfirm} from './useConfirm.tsx';
import {usePoll} from './usePoll.ts';
import {send} from './api.ts';

type Token = {id: number; name: string; role: string; at: number};

export default function Tokens({onSignedOut}: {onSignedOut: () => void}) {
  const {data: tokens, error} = usePoll<Token[]>('/api/tokens', onSignedOut);
  const [name, setName] = useState('');
  const [role, setRole] = useState('viewer');
  const [created, setCreated] = useState('');
  const [failure, setFailure] = useState('');
  const {ask, dialog} = useConfirm();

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
  const revoke = (token: Token) =>
    ask({title: `Revoke "${token.name}"?`, description: 'Agents using it lose access.', actionLabel: 'Revoke', onConfirm: () => send('DELETE', '/api/tokens', {id: token.id}).catch(e => setFailure(e.message))});
  const columns: TableColumn<Token>[] = [
    {key: 'name', header: 'Name', width: proportional(1, {minWidth: 120})},
    {key: 'role', header: 'Role', width: pixel(90)},
    {key: 'at', header: 'Created', width: pixel(190), renderCell: t => <Text>{new Date(t.at).toLocaleString()}</Text>},
    {key: 'actions', header: '', align: 'end', width: pixel(110), renderCell: t => <Button label="Revoke" size="sm" variant="secondary" onClick={() => revoke(t)} />},
  ];

  return (
    <Page title="Agent access (MCP)" error={failure || error} intro="Let an AI agent read status, logs and errors. An admin token can also control processes.">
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
      <Table<Token> data={tokens ?? []} columns={columns} idKey="id" emptyState={<Empty isLoading={!tokens} title="No tokens yet" description="Create one above, then paste the command into your agent." />} />
      {dialog}
    </Page>
  );
}
