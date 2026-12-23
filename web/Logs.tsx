import {useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Button} from '@astryxdesign/core/Button';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import Page from './Page.tsx';
import Empty from './Empty.tsx';
import {usePoll} from './usePoll.ts';
import {clock, type Server} from './format.ts';

type Line = {id: number; at: number; server: string; process: string; stream: string; line: string};

/** Live tail, newest at the bottom. With `server` and `id` it shows one process; with `until` the lines before that moment. */
export function LogView({server, id, until, filter, onSignedOut}: {server?: string; id?: number; until?: number; filter?: ReactNode; onSignedOut: () => void}) {
  const [search, setSearch] = useState('');
  const [isFollowing, setFollowing] = useState(true);
  const query = new URLSearchParams({limit: until ? '30' : '500'});
  if (until) query.set('until', String(until));
  if (server) query.set('server', server);
  if (id !== undefined) query.set('id', String(id));
  if (search) query.set('q', search);
  const path = `/api/logs?${query}`;
  const {data, error} = usePoll<Line[]>(path, onSignedOut);

  // Scrolling up holds the lines still, so they can be read while new ones arrive.
  const held = useRef<Line[]>([]);
  if (isFollowing) held.current = data ?? [];
  const lines = held.current;
  useEffect(() => setFollowing(true), [path]);

  const block = useRef<HTMLPreElement>(null);
  const scroller = () => {
    const root = block.current;
    return root && [root, ...root.querySelectorAll<HTMLElement>('*')].find(el => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY));
  };
  useLayoutEffect(() => {
    const el = scroller();
    if (isFollowing && el) el.scrollTop = el.scrollHeight;
  }, [lines, isFollowing]);
  const hasLines = lines.length > 0;
  useEffect(() => {
    const root = block.current;
    // Scroll events do not bubble, so listen on the way down.
    const track = (event: Event) => {
      const el = event.target as HTMLElement;
      setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
    };
    root?.addEventListener('scroll', track, true);
    return () => root?.removeEventListener('scroll', track, true);
  }, [hasLines]);

  const text = lines.map(l => `${clock(l.at)} ${id === undefined ? `${l.server}/${l.process} ` : ''}${l.stream === 'err' ? 'ERR ' : ''}${l.line}`).join('\n');
  // A log line can itself hold line breaks, so count rows, not entries.
  let row = 1;
  const errorRows = lines.flatMap(l => {
    const rows = l.line.split('\n').map(() => row++);
    return l.stream === 'err' ? rows : [];
  });

  return (
    <VStack gap={3}>
      <HStack gap={3} vAlign="end" wrap="wrap">
        {filter}
        <TextInput label="Search logs" startIcon="search" value={search} onChange={setSearch} />
      </HStack>
      {error && <Text>{error}</Text>}
      {hasLines ? (
        <CodeBlock
          ref={block}
          code={text}
          title={until ? 'Lines before the error' : isFollowing ? 'Live, newest at the bottom' : 'Paused while you read'}
          hasLanguageLabel={false}
          highlightLines={errorRows}
          endContent={isFollowing ? undefined : <Button label="Jump to newest" size="sm" variant="secondary" onClick={() => setFollowing(true)} />}
          size="sm"
          width="100%"
          maxHeight={until ? 320 : 'max(320px, calc(100dvh - 260px))'}
          isWrapped
        />
      ) : (
        <Empty isLoading={!data} title={search ? 'No lines match' : 'No log lines yet'} description={search ? 'Try a shorter search.' : 'Lines appear here as your apps print them.'} />
      )}
    </VStack>
  );
}

export default function Logs({onSignedOut}: {onSignedOut: () => void}) {
  const {data: servers = []} = usePoll<Server[]>('/api/servers', onSignedOut);
  const [source, setSource] = useState('all');
  const sources = servers.flatMap(s => [
    {value: JSON.stringify([s.name]), label: `${s.name}, all apps`},
    ...s.processes.map(p => ({value: JSON.stringify([s.name, p.id]), label: `${s.name} / ${p.name} #${p.id}`})),
  ]);
  const [server, id] = source === 'all' ? [] : (JSON.parse(source) as [string, number?]);
  return (
    <Page title="Logs">
      <LogView
        server={server}
        id={id}
        filter={<Selector label="Source" options={[{value: 'all', label: 'Everything'}, ...sources]} value={source} onChange={v => setSource(v ?? 'all')} />}
        onSignedOut={onSignedOut}
      />
    </Page>
  );
}
