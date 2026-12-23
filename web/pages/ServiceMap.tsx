import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Heading, Text} from '@astryxdesign/core/Text';
import {Link} from '@astryxdesign/core/Link';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import Empty from '@/components/atoms/Empty.tsx';
import Reveal from '@/components/atoms/Reveal.tsx';
import RangeControl from '@/components/molecules/RangeControl.tsx';
import ServiceGraph from '@/components/organisms/ServiceGraph.tsx';
import Page from '@/components/templates/Page.tsx';
import {errorOf} from '@/api/client.ts';
import {useServiceMap} from '@/api/queries.ts';
import type {MapEdge} from '@/api/types.ts';
import {useRange} from '@/hooks/useRange.ts';
import {millis, partName, share} from '@/lib/format.ts';

type Row = MapEdge & {key: string};
const COLUMNS: TableColumn<Row>[] = [
  {key: 'from', header: 'App', width: proportional(1, {minWidth: 100}), renderCell: e => <Link href={`/requests?service=${encodeURIComponent(partName(e.from))}`}>{partName(e.from)}</Link>},
  {key: 'to', header: 'Calls', width: proportional(1, {minWidth: 110}), renderCell: e => <Text wordBreak="break-word">{partName(e.to)}</Text>},
  {key: 'count', header: 'Count', align: 'end', width: pixel(90), renderCell: e => <Text hasTabularNumbers>{e.count.toLocaleString()}</Text>},
  {key: 'failed', header: 'Failed', align: 'end', width: pixel(80), renderCell: e => <Text hasTabularNumbers color={e.failed ? undefined : 'secondary'}>{share(e)}</Text>},
  {key: 'mean', header: 'Average', align: 'end', width: pixel(90), renderCell: e => <Text hasTabularNumbers>{millis(e.mean)}</Text>},
  {key: 'p95', header: '95% under', align: 'end', width: pixel(115), renderCell: e => <Text hasTabularNumbers>{millis(e.p95)}</Text>},
];
const NARROW = COLUMNS.filter(c => ['from', 'to', 'p95'].includes(c.key));

export default function ServiceMap() {
  const [range, setRange] = useRange();
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const query = useServiceMap(range);
  return (
    <Page title="Service map" error={errorOf(query)} intro="Which app calls which app, database and outside service. Red means 1% or more failed; a thicker line means more calls.">
      <HStack hAlign="end"><RangeControl value={range} onChange={setRange} /></HStack>
      <Reveal data={query.data} height={320} hasFailed={Boolean(query.error)}>{({nodes, edges}) => nodes.length ? (
        <>
          <ServiceGraph nodes={nodes} edges={edges} />
          <VStack gap={3}>
            <Heading level={2}>Connections</Heading>
            <Table<Row> data={[...edges].sort((a, b) => b.total - a.total).map(e => ({...e, key: `${e.from} ${e.to}`}))} columns={isNarrow ? NARROW : COLUMNS} idKey="key" density="compact" dividers="rows" hasHover
              emptyState={<Empty isLoading={false} title="No calls in this time" description="These apps called no database or other service." />} />
          </VStack>
        </>
      ) : (
        <VStack gap={2}>
          <Text>No app has sent requests in this time.</Text>
          <Link href="/requests">See how to connect one</Link>
        </VStack>
      )}</Reveal>
    </Page>
  );
}
