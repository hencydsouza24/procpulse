import {useDeferredValue, useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {parseAsString, useQueryState} from 'nuqs';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Button} from '@astryxdesign/core/Button';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import Empty from '@/components/atoms/Empty.tsx';
import {useLogs} from '@/api/queries.ts';
import type {LogLine} from '@/api/types.ts';
import {clock} from '@/lib/format.ts';

const NEAR_END = 24;

/** Live tail, newest at the bottom. With `server` and `id` it shows one process; with `until` the lines before that moment. */
export default function LogView({server, id, until, filter}: {server?: string; id?: number; until?: number; filter?: ReactNode}) {
  const [search, setSearch] = useQueryState('q', parseAsString.withDefault(''));
  const [isFollowing, setFollowing] = useState(true);
  // Typing stays quick while the list catches up.
  const q = useDeferredValue(search) || undefined;
  const {data, error} = useLogs({server, id, until, q, limit: until ? 30 : 500});

  // Scrolling up holds the lines still, so they can be read while new ones arrive.
  const held = useRef<LogLine[]>([]);
  if (isFollowing) held.current = data ?? [];
  const lines = held.current;
  useEffect(() => setFollowing(true), [server, id, until, q]);

  const block = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    const root = block.current;
    if (!root || !isFollowing) return;
    const scroller = [root, ...root.querySelectorAll<HTMLElement>('*')].find(el => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY));
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [lines, isFollowing]);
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
        <TextInput label="Search logs" startIcon="search" value={search} onChange={value => void setSearch(value || null)} />
      </HStack>
      {error && <Text>{error.message}</Text>}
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
