import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import type {SpanKind, TraceStep} from '@/api/types.ts';
import {millis} from '@/lib/format.ts';
import {arrange} from '@/lib/trace.ts';

const KINDS: Record<SpanKind, {label: string; color: string}> = {
  request: {label: 'Request', color: 'var(--color-data-categorical-blue)'},
  job: {label: 'Job', color: 'var(--color-data-categorical-cyan)'},
  database: {label: 'Database', color: 'var(--color-data-categorical-brown)'},
  external: {label: 'Other service', color: 'var(--color-data-categorical-purple)'},
  other: {label: 'Inside the app', color: 'var(--color-data-neutral)'},
};
const MAX_INDENT = 8;
/** A phone has no room for more. */
const MAX_INDENT_NARROW = 2;
/** However long the request took, it is drawn in this time. */
const REPLAY_MS = 700;
type Row = ReturnType<typeof arrange>[number];

/** Every step of a request on one time axis, so what it waited for stands out. */
export default function Waterfall({spans}: {spans: TraceStep[]}) {
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const rows = arrange(spans);
  const end = Math.max(...spans.map(s => s.start + s.duration), 0.001);
  const used = Object.entries(KINDS).filter(([kind]) => spans.some(s => s.kind === kind));
  const services = new Set(spans.map(s => s.service)).size;
  const columns: TableColumn<Row>[] = [
    {key: 'name', header: 'Step', width: proportional(1, {minWidth: 150}), renderCell: s => (
      <VStack gap={0} style={{paddingInlineStart: `calc(var(--spacing-3) * ${Math.min(s.depth, isNarrow ? MAX_INDENT_NARROW : MAX_INDENT)})`}}>
        <Text wordBreak="break-word">{s.name}</Text>
        {(s.failed || s.status || services > 1) && (
          <Text type="supporting" color="secondary">{[services > 1 && s.service, s.status && `status ${s.status}`, s.failed && 'failed'].filter(Boolean).join(' · ')}</Text>
        )}
      </VStack>
    )},
    {key: 'start', header: 'When', width: proportional(1, {minWidth: 110}), renderCell: s => (
      <svg width="100%" height={14} role="img" aria-label={`Started after ${millis(s.start)}, took ${millis(s.duration)}`}>
        <rect x={`${(100 * s.start) / end}%`} width={`${Math.max((100 * s.duration) / end, 0.4)}%`} height={14} rx={2} className="t-grow"
          style={{animationDelay: `${(REPLAY_MS * s.start) / end}ms`, animationDuration: `${Math.max((REPLAY_MS * s.duration) / end, 80)}ms`}} fill={s.failed ? 'var(--color-error)' : KINDS[s.kind].color} />
      </svg>
    )},
    {key: 'duration', header: 'Took', align: 'end', width: pixel(80), renderCell: s => <Text hasTabularNumbers>{millis(s.duration)}</Text>},
  ];
  return (
    <VStack gap={3}>
      <HStack gap={3} wrap="wrap">
        {[...used.map(([, kind]) => kind), ...(spans.some(s => s.failed) ? [{label: 'Failed', color: 'var(--color-error)'}] : [])].map(({label, color}) => (
          <HStack key={label} gap={1} vAlign="center">
            <svg width={10} height={10} aria-hidden><rect width={10} height={10} rx={2} fill={color} /></svg>
            <Text type="supporting">{label}</Text>
          </HStack>
        ))}
      </HStack>
      <Table<Row> data={rows} columns={columns} idKey="id" density="compact" dividers="rows" hasHover />
    </VStack>
  );
}
