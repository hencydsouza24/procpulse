import {useEffect, useState} from 'react';
import {Layout, LayoutContent, LayoutHeader} from '@astryxdesign/core/Layout';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text, Heading} from '@astryxdesign/core/Text';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Button} from '@astryxdesign/core/Button';
import {Table} from '@astryxdesign/core/Table';
import type {TableColumn} from '@astryxdesign/core/Table';
import Login from './Login.tsx';

type Process = {id: number; name: string; status: string; cpu: number; memory: number; restarts: number};
type Server = {name: string; online: boolean; processes: Process[]};
type Row = Process & {key: string; server: string; state: string};

const columns: TableColumn<Row>[] = [
  {key: 'name', header: 'Process'},
  {key: 'server', header: 'Server'},
  {
    key: 'state',
    header: 'Status',
    renderCell: row => (
      <HStack gap={2} vAlign="center">
        <StatusDot variant={row.state === 'online' ? 'success' : 'error'} label={row.state} />
        <Text>{row.state}</Text>
      </HStack>
    ),
  },
  {key: 'cpu', header: 'CPU', align: 'end', renderCell: row => <Text>{row.cpu}%</Text>},
  {key: 'memory', header: 'Memory', align: 'end', renderCell: row => <Text>{Math.round(row.memory / 1048576)} MB</Text>},
  {key: 'restarts', header: 'Restarts', align: 'end'},
];

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default function App() {
  const [isSignedOut, setSignedOut] = useState(false);
  const [servers, setServers] = useState<Server[]>([]);
  const [isUnreachable, setUnreachable] = useState(false);

  useEffect(() => {
    if (isSignedOut) return;
    // shortcut: polls every 2s, live push arrives with log streaming (ticket 05).
    const load = () =>
      fetch('/api/servers')
        .then(async response => {
          if (response.status === 401) return setSignedOut(true);
          if (!response.ok) throw new Error(response.statusText);
          setServers(await response.json());
          setUnreachable(false);
        })
        .catch(() => setUnreachable(true));
    load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [isSignedOut]);

  if (isSignedOut) return <Login onSignedIn={() => setSignedOut(false)} />;

  const signOut = () => fetch('/api/logout', {method: 'POST'}).then(() => {
    setServers([]);
    setSignedOut(true);
  });

  const rows: Row[] = servers.flatMap(server =>
    server.processes.map(process => ({
      ...process,
      key: `${server.name}:${process.id}`,
      server: server.name,
      state: server.online ? process.status : 'server offline',
    })),
  );

  return (
    <Layout
      height="fill"
      header={
        <LayoutHeader hasDivider padding={4}>
          <VStack gap={4}>
            <HStack hAlign="between" vAlign="center">
              <Heading level={1}>Procpulse</Heading>
              <Button label="Sign out" variant="ghost" onClick={signOut} />
            </HStack>
            <Text type="supporting" color="secondary">
              {isUnreachable
                ? 'Cannot reach the Procpulse server. Data below may be old.'
                : servers.length === 0
                  ? 'No server connected yet. Run pm2 link on a server to add it.'
                  : `${count(rows.length, 'process', 'processes')} on ${count(servers.length, 'server', 'servers')}`}
            </Text>
          </VStack>
        </LayoutHeader>
      }
      content={
        <LayoutContent role="main" padding={0}>
          <Table<Row> data={rows} columns={columns} idKey="key" density="balanced" dividers="rows" textOverflow="truncate" hasHover />
        </LayoutContent>
      }
    />
  );
}
