import {useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {useNavigate} from 'react-router';
import {parseAsInteger, parseAsString, useQueryState} from 'nuqs';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {DateTimeInput, type ISODateTimeString} from '@astryxdesign/core/DateTimeInput';
import {Button} from '@astryxdesign/core/Button';
import {DropdownMenu} from '@astryxdesign/core/DropdownMenu';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import Empty from '@/components/atoms/Empty.tsx';
import {useKeptTraces, useLogs} from '@/api/queries.ts';
import type {LogLine} from '@/api/types.ts';
import {clock, dateTime, localIso, millis} from '@/lib/format.ts';
import {traceIds, withoutTraceIds} from '@/lib/trace.ts';

const NEAR_END = 24;
const LIMIT = 500;

/** Live tail, newest at the bottom. With `server` and `id` it shows one process; with `until` the lines before that moment. */
export default function LogView({server, id, until, filter}: {server?: string; id?: number; until?: number; filter?: ReactNode}) {
  const [search, setSearch] = useQueryState('q', parseAsString.withDefault(''));
  // The moment being looked back from, kept in the address; empty means live.
  const [before, setBefore] = useQueryState('before', parseAsInteger);
  const end = until ?? before ?? undefined;
  const [isFollowing, setFollowing] = useState(true);
  // Typing stays quick while the list catches up.
  const q = useDeferredValue(search) || undefined;
  const {data, error} = useLogs({server, id, until: end, q, limit: until ? 30 : LIMIT});

  // Scrolling up holds the lines still, so they can be read while new ones arrive.
  const held = useRef<LogLine[]>([]);
  if (isFollowing) held.current = data ?? [];
  const lines = held.current;
  useEffect(() => setFollowing(true), [server, id, end, q]);

  const block = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    const root = block.current;
    if (!root || !isFollowing) return;
    const scroller = [root, ...root.querySelectorAll<HTMLElement>('*')].find(el => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY));
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [lines, isFollowing]);
  const navigate = useNavigate();
  const ids = useMemo(() => traceIds(lines.map(l => l.line)), [lines]);
  const kept = useKeptTraces(ids).data ?? [];
  const hasLines = lines.length > 0;
  useEffect(() => {
    const root = block.current;
    const track = (event: Event) => {
      const el = event.target as HTMLElement;
      setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END);
    };
    // Scroll events do not bubble, so listen on the way down.
    const options = {capture: true, passive: true};
    root?.addEventListener('scroll', track, options);
    return () => root?.removeEventListener('scroll', track, options);
  }, [hasLines]);

  const text = lines.map(l => `${before ? dateTime(l.at) : clock(l.at)} ${id === undefined ? `${l.server}/${l.process} ` : ''}${l.stream === 'err' ? 'ERR ' : ''}${withoutTraceIds(l.line)}`).join('\n');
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
        <TextInput label="Search logs" startIcon="search" value={search} onChange={value => void setSearch(value || null)} />
        {!until && (
          <DateTimeInput label="Up to" hasSeconds hasClear value={before ? (localIso(before) as ISODateTimeString) : undefined}
            onChange={value => void setBefore(value ? new Date(value).getTime() : null)} />
        )}
        {!until && lines.length >= LIMIT && <Button label="Older lines" variant="secondary" onClick={() => void setBefore(lines[0].at)} />}
        {!until && before && <Button label="Back to live" variant="secondary" onClick={() => void setBefore(null)} />}
        {ids.length > 0 && kept.length > 0 && (
          <DropdownMenu button={{label: 'Requests in these lines', variant: 'secondary'}} menuMaxHeight={400}
            items={kept.map(t => ({label: `${clock(t.at)} ${t.name}, ${millis(t.duration)}${t.failed ? ', failed' : ''}`, onClick: () => void navigate(`/requests/${t.id}`)}))} />
        )}
      </HStack>
      {error && <Text>{error.message}</Text>}
      {hasLines ? (
        <CodeBlock
          ref={block}
          code={text}
          title={until ? 'Lines before the error' : before ? `Up to ${dateTime(before)}` : isFollowing ? 'Live, newest at the bottom' : 'Paused while you read'}
          hasLanguageLabel={false}
          highlightLines={errorRows}
          endContent={isFollowing || end ? undefined : <Button label="Jump to newest" size="sm" variant="secondary" onClick={() => setFollowing(true)} />}
          size="sm"
          width="100%"
          maxHeight={until ? 320 : 'max(320px, calc(100dvh - 260px))'}
          isWrapped
        />
      ) : (
        <Empty isLoading={!data} title={search ? 'No lines match' : before ? 'Nothing recorded before then' : 'No log lines yet'} description={search ? 'Try a shorter search.' : before ? 'Choose a later time, or go back to live.' : 'Lines appear here as your apps print them.'} />
      )}
    </VStack>
  );
}
