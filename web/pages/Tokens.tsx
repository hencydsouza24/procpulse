import {useState, type FormEvent} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import Empty from '@/components/atoms/Empty.tsx';
import Page from '@/components/templates/Page.tsx';
import {errorOf} from '@/api/client.ts';
import {useTokens} from '@/api/queries.ts';
import {useCreateToken, useRevokeToken} from '@/api/mutations.ts';
import type {Token} from '@/api/types.ts';
import {dateTime} from '@/lib/format.ts';
import {useConfirm} from '@/stores/confirm.ts';

export default function Tokens() {
  const tokens = useTokens();
  const create = useCreateToken();
  const revoke = useRevokeToken();
  const ask = useConfirm(s => s.ask);
  const [name, setName] = useState('');
  const [role, setRole] = useState('viewer');

  const isNarrow = useMediaQuery('(max-width: 900px)');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate({name, role}, {onSuccess: () => setName('')});
  };
  const columns: TableColumn<Token>[] = [
    {key: 'name', header: 'Name', width: proportional(1, {minWidth: 120})},
    {key: 'role', header: 'Role', width: pixel(90)},
    {key: 'at', header: 'Created', width: pixel(190), renderCell: t => <Text>{dateTime(t.at)}</Text>},
    {key: 'actions', header: '', align: 'end', width: pixel(110), renderCell: t => (
      <Button label="Revoke" size="sm" variant="secondary" onClick={() =>
        ask({title: `Revoke "${t.name}"?`, description: 'Agents using it lose access.', actionLabel: 'Revoke', onConfirm: () => revoke.mutate({id: t.id})})} />
    )},
  ];

  return (
    <Page title="Agent access (MCP)" error={errorOf(create, revoke, tokens)} intro="Let an AI agent read status, logs and errors. An admin token can also control processes and change alerts, checks and dashboards.">
      <form onSubmit={submit}>
        <HStack gap={3} vAlign="end" wrap="wrap">
          <TextInput label="Name" value={name} onChange={setName} placeholder="claude" />
          <Selector label="Role" options={['viewer', 'admin']} value={role} onChange={v => setRole(v ?? 'viewer')} />
          <Button label="Create token" type="submit" variant="primary" isLoading={create.isPending} />
        </HStack>
      </form>
      {create.data && (
        <VStack gap={3}>
          <Banner status="warning" title="Copy this now. The token is not shown again." />
          <CodeBlock language="bash" isWrapped width="100%" code={`claude mcp add --transport http procpulse ${location.origin}/mcp --header "Authorization: Bearer ${create.data.token}"`} />
          <Text>Optional: a skill that teaches it to set up apps and investigate problems.</Text>
          <CodeBlock language="bash" isWrapped width="100%" code="npx skills add hencydsouza24/procpulse" />
        </VStack>
      )}
      <Table<Token> data={tokens.data ?? []} columns={columns.filter(c => !isNarrow || c.key !== 'at')} idKey="id" emptyState={<Empty isLoading={!tokens.data} title="No tokens yet" description="Create one above, then paste the command into your agent." />} />
    </Page>
  );
}
