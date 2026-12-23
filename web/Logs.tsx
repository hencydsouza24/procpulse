import {useState} from 'react';
import {HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import Page from './Page.tsx';
import {usePoll} from './usePoll.ts';
import {clock, type Server} from './format.ts';

type Line = {id: number; at: number; server: string; process: string; stream: string; line: string};

/** Live tail. With `server` and `id` it shows one process, otherwise everything, with a server filter. */
export function LogView({server, id, until, onSignedOut}: {server?: string; id?: number; until?: number; onSignedOut: () => void}) {
  const [search, setSearch] = useState('');
  const query = new URLSearchParams({limit: until ? '30' : '500'});
  if (until) query.set('until', String(until));
  if (server) query.set('server', server);
  if (id !== undefined) query.set('id', String(id));
  if (search) query.set('q', search);
  const {data: lines = [], error} = usePoll<Line[]>(`/api/logs?${query}`, onSignedOut);
  const text = lines.map(l => `${clock(l.at)} ${id === undefined ? `${l.server}/${l.process} ` : ''}${l.stream === 'err' ? 'ERR ' : ''}${l.line}`).join('\n');

  return (
    <>
      <TextInput label="Search logs" value={search} onChange={setSearch} />
      {error && <Text>{error}</Text>}
      {lines.length ? <CodeBlock code={text} width="100%" maxHeight={520} isWrapped /> : <Text color="secondary">No log lines{search ? ' match' : ' yet'}.</Text>}
    </>
  );
}

export default function Logs({onSignedOut}: {onSignedOut: () => void}) {
  const {data: servers = []} = usePoll<Server[]>('/api/servers', onSignedOut);
  const [server, setServer] = useState('All servers');
  return (
    <Page title="Logs">
      <HStack gap={3}>
        <Selector label="Server" options={['All servers', ...servers.map(s => s.name)]} value={server} onChange={v => setServer(v ?? 'All servers')} />
      </HStack>
      <LogView server={server === 'All servers' ? undefined : server} onSignedOut={onSignedOut} />
    </Page>
  );
}
