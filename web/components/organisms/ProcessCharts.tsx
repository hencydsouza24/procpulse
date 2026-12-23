import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Card} from '@astryxdesign/core/Card';
import Chart from '@/components/molecules/Chart.tsx';
import RangeControl from '@/components/molecules/RangeControl.tsx';
import type {ProcessDetail, Sample} from '@/api/types.ts';
import type {Range} from '@/hooks/useRange.ts';
import {bytes} from '@/lib/format.ts';

// Units for the metrics PM2 adds on its own; custom metrics show as plain numbers.
const UNITS: Record<string, string> = {'Heap Size': ' MiB', 'Used Heap Size': ' MiB', 'Heap Usage': '%', 'Event Loop Latency': ' ms', 'Event Loop Latency p95': ' ms'};

export default function ProcessCharts({detail: {process, history}, range, onRange}: {detail: ProcessDetail; range: Range; onRange: (range: Range) => void}) {
  const series = (read: (s: Sample) => number | undefined) =>
    history.flatMap(s => {
      const value = read(s);
      return value === undefined ? [] : [{at: s.at, value}];
    });
  return (
    <VStack gap={3}>
      <HStack><RangeControl value={range} onChange={onRange} /></HStack>
      <Grid columns={{minWidth: 300}} gap={3}>
        <Card><Chart title="CPU" points={series(s => s.cpu)} format={v => `${v}%`} /></Card>
        <Card><Chart title="Memory" points={series(s => s.memory)} format={bytes} /></Card>
        <Card><Chart title="Restarts" points={series(s => s.restarts)} format={String} /></Card>
        {Object.keys(process.metrics).sort().map(name => (
          <Card key={name}><Chart title={name} points={series(s => s.metrics[name])} format={v => `${Math.round(v * 100) / 100}${UNITS[name] ?? ''}`} /></Card>
        ))}
      </Grid>
    </VStack>
  );
}
