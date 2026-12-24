import {useState, type FormEvent} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Card} from '@astryxdesign/core/Card';
import {Text, Heading} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import Page from '@/components/templates/Page.tsx';
import Empty from '@/components/atoms/Empty.tsx';
import RemoveServerDialog from '@/components/organisms/RemoveServerDialog.tsx';
import HelperDialog from '@/components/organisms/HelperDialog.tsx';
import {HelperStep, LinkStep, Step} from '@/components/molecules/SetupSteps.tsx';
import PackageSetup from '@/components/molecules/PackageSetup.tsx';
import VercelSetup from '@/components/molecules/VercelSetup.tsx';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {errorOf} from '@/api/client.ts';
import {useKeys, useServers} from '@/api/queries.ts';
import {useCreateKey, useRevokeKey} from '@/api/mutations.ts';
import type {Key, Server} from '@/api/types.ts';
import {dateTime} from '@/lib/format.ts';
import {useConfirm} from '@/stores/confirm.ts';

export default function Servers() {
  const keyQuery = useKeys();
  const serverQuery = useServers();
  const keys = keyQuery.data;
  const servers = serverQuery.data;
  const createKey = useCreateKey();
  const revokeKey = useRevokeKey();
  const created = createKey.data;
  const ask = useConfirm(s => s.ask);
  const serverName = created?.label.replace(/[^\w.-]/g, '-');
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const [label, setLabel] = useState('');
  const [removing, setRemoving] = useState<string>();
  const [helperFor, setHelperFor] = useState<{name: string; isUpdate: boolean}>();

  const create = (event: FormEvent) => {
    event.preventDefault();
    createKey.mutate({label}, {onSuccess: () => setLabel('')});
  };
  const revoke = (key: Key) =>
    ask({title: `Revoke "${key.label}"?`, description: 'Servers using it are disconnected.', actionLabel: 'Revoke', onConfirm: () => revokeKey.mutate({publicKey: key.publicKey})});

  // A key learns its server's name the first time it is used.
  const linked = servers?.find(s => s.online && s.name === keys?.find(k => k.publicKey === created?.publicKey)?.server);

  const serverColumns: TableColumn<Server>[] = [
    {key: 'name', header: 'Name', width: proportional(1, {minWidth: 130})},
    {key: 'online', header: 'PM2', width: pixel(118), renderCell: s => <Badge variant={s.online ? 'success' : 'error'} label={s.online ? 'Connected' : 'Offline'} />},
    {key: 'hasHelper', header: 'Helper', width: proportional(1, {minWidth: isNarrow ? 130 : 200}), renderCell: s => (
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Badge variant={!s.hasHelper ? 'neutral' : s.helperOutdated ? 'warning' : 'success'} label={!s.hasHelper ? 'Not connected' : s.helperOutdated ? 'Out of date' : 'Connected'} />
        {(!s.hasHelper || s.helperOutdated) && <Button label={s.hasHelper ? 'Update' : 'Set up'} size="sm" variant="secondary" onClick={() => setHelperFor({name: s.name, isUpdate: s.hasHelper})} />}
      </HStack>
    )},
    {key: 'server', header: 'Versions', width: proportional(1, {minWidth: 170}), renderCell: s => <Text color="secondary">PM2 {s.server.pm2Version ?? '-'}, Node {s.server.nodeVersion ?? '-'}</Text>},
    ...(servers?.some(s => !s.online) ? [{key: 'actions', header: '', align: 'end' as const, width: pixel(110), renderCell: (s: Server) => !s.online && <Button label="Remove" size="sm" variant="secondary" onClick={() => setRemoving(s.name)} />}] : []),
  ];
  const keyColumns: TableColumn<Key>[] = [
    {key: 'label', header: 'Name', width: proportional(1, {minWidth: 120})},
    {key: 'server', header: 'Used by', width: proportional(1, {minWidth: 120}), renderCell: key => <Text>{key.server ?? 'No PM2 server'}</Text>},
    {key: 'publicKey', header: 'Public key', width: proportional(1, {minWidth: 150})},
    {key: 'at', header: 'Created', width: pixel(190), renderCell: key => <Text>{dateTime(key.at)}</Text>},
    {key: 'actions', header: '', align: 'end', width: pixel(110), renderCell: key => <Button label="Revoke" size="sm" variant="secondary" onClick={() => revoke(key)} />},
  ];

  return (
    <Page title="Servers" error={errorOf(createKey, revokeKey, keyQuery, serverQuery)}>
      <VStack gap={3}>
        <Heading level={2}>Add a server</Heading>
        <form onSubmit={create}>
          <HStack gap={3} vAlign="end">
            <TextInput label="Server name" value={label} onChange={setLabel} placeholder="web-1" />
            <Button label="Create key" type="submit" variant="primary" isLoading={createKey.isPending} />
          </HStack>
        </form>
        {created && (
          <Card>
            <VStack gap={5}>
              {!linked && <Banner status="warning" title="Copy the secret key now. It is not shown again." />}
              <Step title={`Connect ${created.label}`} isDone={Boolean(linked)} waiting="Waiting">
                <PackageSetup publicKey={created.publicKey} secretKey={created.secretKey} server={serverName} />
              </Step>
              <Collapsible trigger="Without changing an app" defaultIsOpen={false}>
                <VStack gap={5}>
                  <Text>These two commands give everything except requests and OpenTelemetry metrics.</Text>
              <LinkStep isDone={Boolean(linked)} command={`pm2 link ${created.secretKey} ${created.publicKey} ${serverName} --info-node ${location.origin}`} />
              <HelperStep title="2. Add the helper (recommended)" isDone={Boolean(linked?.hasHelper && !linked.helperOutdated)} />
                </VStack>
              </Collapsible>
              <VercelSetup publicKey={created.publicKey} secretKey={created.secretKey} />
              <HStack gap={2} hAlign="end">
                <Button label={linked ? 'Done' : 'Close'} variant={linked ? 'primary' : 'secondary'} onClick={() => createKey.reset()} />
              </HStack>
            </VStack>
          </Card>
        )}
      </VStack>
      <VStack gap={3}>
        <Heading level={2}>Connected servers</Heading>
        <Table<Server> data={servers ?? []} columns={serverColumns.filter(c => !isNarrow || c.key !== 'server')} idKey="name" emptyState={<Empty isLoading={!servers} title="No server connected yet" description="Name one above, then follow the steps it gives you." />} />
      </VStack>
      <VStack gap={3}>
        <Heading level={2}>Keys</Heading>
        <Text color="secondary">One per server, so you can cut off one without touching the others.</Text>
        <Table<Key> data={keys ?? []} columns={keyColumns.filter(c => !isNarrow || !['publicKey', 'at'].includes(c.key))} idKey="publicKey" emptyState={<Empty isLoading={!keys} title="No keys yet" description="Adding a server creates one." />} />
      </VStack>
      {removing && <RemoveServerDialog server={removing} onClose={() => setRemoving(undefined)} />}
      {helperFor && <HelperDialog server={helperFor.name} isUpdate={helperFor.isUpdate} onClose={() => setHelperFor(undefined)} />}
    </Page>
  );
}
