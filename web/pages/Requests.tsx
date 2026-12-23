import type {ReactNode} from 'react';
import {parseAsString, parseAsStringLiteral, useQueryStates} from 'nuqs';
import {Button} from '@astryxdesign/core/Button';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Heading, Text} from '@astryxdesign/core/Text';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Link} from '@astryxdesign/core/Link';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Selector} from '@astryxdesign/core/Selector';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import Empty from '@/components/atoms/Empty.tsx';
import RangeControl from '@/components/molecules/RangeControl.tsx';
import Page from '@/components/templates/Page.tsx';
import {errorOf} from '@/api/client.ts';
import {useOperations, useTraces} from '@/api/queries.ts';
import type {Operation, TraceSummary} from '@/api/types.ts';
import {useRange} from '@/hooks/useRange.ts';
import {dateTime, millis} from '@/lib/format.ts';

const SHOW = ['newest', 'slowest', 'failed'] as const;
const ALL = 'all';
const setup = `OTEL_SERVICE_NAME=my-app
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=${location.origin}/v1/traces
OTEL_EXPORTER_OTLP_HEADERS=x-km-public=<public key>,x-km-secret=<secret key>
OTEL_EXPORTER_OTLP_PROTOCOL=http/json
NODE_OPTIONS=--require=@opentelemetry/auto-instrumentations-node/register`;

const time = (key: 'mean' | 'p95' | 'total', header: string, width: number): TableColumn<Row> =>
  ({key, header, align: 'end', width: pixel(width), renderCell: o => <Text hasTabularNumbers>{millis(o[key])}</Text>});
type Row = Operation & {key: string};
const rowsOf = (operations: Operation[] = [], kinds: string[]): Row[] =>
  operations.filter(o => kinds.includes(o.kind)).map(o => ({...o, key: `${o.service} ${o.kind} ${o.name}`}));

export default function Requests() {
  const [range, setRange] = useRange();
  const [{service, name, show}, set] = useQueryStates({service: parseAsString, name: parseAsString, show: parseAsStringLiteral(SHOW).withDefault('newest')});
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const operationQuery = useOperations(range, service ?? undefined);
  const traceQuery = useTraces(range, {service: service ?? undefined, name: name ?? undefined, show});
  const {services = [], operations} = operationQuery.data ?? {};

  const columns = (header: string, first?: (o: Row) => ReactNode): TableColumn<Row>[] => {
    const all: TableColumn<Row>[] = [
      {key: 'name', header, width: proportional(3, {minWidth: 150}), renderCell: o => (
        <VStack gap={0}>
          {first?.(o) ?? <Text wordBreak="break-word">{o.name}</Text>}
          {isNarrow && services.length > 1 && <Text type="supporting" color="secondary">{o.service}</Text>}
        </VStack>
      )},
      {key: 'service', header: 'App', width: proportional(1, {minWidth: 110})},
      {key: 'count', header: 'Count', align: 'end', width: pixel(90), renderCell: o => <Text hasTabularNumbers>{o.count.toLocaleString()}</Text>},
      {key: 'failed', header: 'Failed', align: 'end', width: pixel(80), renderCell: o => <Text hasTabularNumbers color={o.failed ? undefined : 'secondary'}>{Math.round((1000 * o.failed) / o.count) / 10}%</Text>},
      time('mean', 'Average', 90),
      time('p95', '95% under', 100),
      time('total', 'Total time', 105),
    ];
    return isNarrow ? all.filter(c => ['name', 'count', 'p95'].includes(c.key)) : all;
  };
  const recorded: TableColumn<TraceSummary>[] = [
    {key: 'name', header: 'Request', width: proportional(2, {minWidth: 150}), renderCell: t => (
      <HStack gap={2} vAlign="center">
        <StatusDot variant={t.failed ? 'error' : 'success'} label={t.failed ? 'failed' : 'worked'} />
        <Link href={`/requests/${t.id}`}>{t.name}</Link>
      </HStack>
    )},
    ...(isNarrow ? [] : [
      {key: 'service', header: 'App', width: proportional(1, {minWidth: 110})},
      {key: 'steps', header: 'Steps', align: 'end' as const, width: pixel(80)},
    ]),
    {key: 'duration', header: 'Took', align: 'end', width: pixel(80), renderCell: t => <Text hasTabularNumbers>{millis(t.duration)}</Text>},
    {key: 'at', header: 'When', width: pixel(190), renderCell: t => <Text>{dateTime(t.at)}</Text>},
  ];
  const table = (rows: Row[], header: string, title: string, first?: (o: Row) => ReactNode) => (
    <Table<Row> data={rows} columns={columns(header, first)} idKey="key" density="compact" dividers="rows" hasHover emptyState={<Empty isLoading={!operations} title={title} />} />
  );
  const isUnused = operations?.length === 0 && !service;

  return (
    <Page title="Requests" error={errorOf(operationQuery, traceQuery)} intro="Which endpoints, jobs and queries take the time. The most total time comes first.">
      <HStack gap={3} vAlign="end" hAlign="between" wrap="wrap">
        <Selector label="App" value={service ?? ALL} onChange={value => void set({service: value === ALL ? null : value, name: null})}
          options={[{value: ALL, label: 'All apps'}, ...[...new Set([...services, ...(service ? [service] : [])])].map(s => ({value: s, label: s}))]} />
        <RangeControl value={range} onChange={setRange} />
      </HStack>
      {isUnused ? (
        <VStack gap={3}>
          <Heading level={2}>Nothing received in this time</Heading>
          <Text>Apps send this through OpenTelemetry. Install @opentelemetry/api and @opentelemetry/auto-instrumentations-node in the app, set these variables and restart it. The keys are the ones from the Servers page.</Text>
          <CodeBlock code={setup} size="sm" isWrapped width="100%" hasLanguageLabel={false} />
        </VStack>
      ) : (
        <>
          <VStack gap={3}>
            <Heading level={2}>Endpoints and jobs</Heading>
            {table(rowsOf(operations, ['request', 'job']), 'Name', 'No requests in this time', o => (
              <Link href="#recorded" onClick={() => void set({service: o.service, name: o.name})}>{o.name}</Link>
            ))}
          </VStack>
          <VStack gap={3}>
            <Heading level={2}>What they wait on</Heading>
            {table(rowsOf(operations, ['database', 'external']), 'Database query or other service', 'No queries or calls in this time')}
          </VStack>
          <VStack gap={3} id="recorded">
            <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
              <Heading level={2}>Recorded requests</Heading>
              <SegmentedControl label="Show" size="sm" value={show} onChange={value => void set({show: value as (typeof SHOW)[number]})}>
                <SegmentedControlItem value="newest" label="Newest" />
                <SegmentedControlItem value="slowest" label="Slowest" />
                <SegmentedControlItem value="failed" label="Failed" />
              </SegmentedControl>
            </HStack>
            {name ? (
              <HStack gap={2} vAlign="center" wrap="wrap"><Text>Only {name}</Text><Button label="Show all" size="sm" variant="secondary" onClick={() => void set({name: null})} /></HStack>
            ) : (
              <Text color="secondary">Every step is kept for requests that failed or took over a second, and for 1 in 50 of the rest, for 7 days.</Text>
            )}
            <Table<TraceSummary> data={traceQuery.data ?? []} columns={recorded} idKey="id" density="compact" dividers="rows" hasHover
              emptyState={<Empty isLoading={!traceQuery.data} title={show === 'failed' ? 'No failed requests' : 'Nothing recorded in this time'} description={show === 'failed' ? undefined : 'Quick requests that worked are only recorded now and then.'} />} />
          </VStack>
        </>
      )}
    </Page>
  );
}
