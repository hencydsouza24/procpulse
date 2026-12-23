import {useState} from 'react';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Layout, LayoutContent} from '@astryxdesign/core/Layout';
import {VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import Chart from '@/components/molecules/Chart.tsx';
import RangeControl from '@/components/molecules/RangeControl.tsx';
import {useCheckHistory} from '@/api/queries.ts';
import type {Check} from '@/api/types.ts';
import type {Range} from '@/hooks/useRange.ts';

const milliseconds = (v: number) => `${v} ms`;

export default function CheckHistoryDialog({check, onClose}: {check: Check; onClose: () => void}) {
  const [range, setRange] = useState<Range>({range: '24h'});
  const {data} = useCheckHistory(check.id, range);
  const lastFailure = data?.points.findLast(p => !p.ok);
  return (
    <Dialog isOpen onOpenChange={onClose} width={720}>
      <Layout header={<DialogHeader title={check.name} subtitle={check.target} onOpenChange={onClose} />} content={<LayoutContent><VStack gap={4}>
        <RangeControl value={range} onChange={setRange} />
        {data ? (
          <>
            <Chart title="Answer time" points={data.points.map(p => ({at: p.at, value: p.latency}))} format={milliseconds} />
            <Text color="secondary">{lastFailure ? `Last failure: ${new Date(lastFailure.at).toLocaleString()}` : 'No failures in this range.'}</Text>
          </>
        ) : <Skeleton height={140} />}
      </VStack></LayoutContent>} />
    </Dialog>
  );
}
