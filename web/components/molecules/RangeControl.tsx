import {useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {DateTimeInput, type ISODateTimeString} from '@astryxdesign/core/DateTimeInput';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack} from '@astryxdesign/core/Stack';
import FormDialog from './FormDialog.tsx';
import {RANGES, type Range} from '@/hooks/useRange.ts';
import {localIso, when} from '@/lib/format.ts';

const HOUR = 60 * 60 * 1000;

function DatesDialog({value, onChange, onClose}: {value: Range; onChange: (range: Range) => void; onClose: () => void}) {
  const [from, setFrom] = useState('from' in value ? value.from : Date.now() - HOUR);
  const [to, setTo] = useState('to' in value ? value.to : Date.now());
  const input = (label: string, at: number, set: (at: number) => void) => (
    <DateTimeInput label={label} value={localIso(at) as ISODateTimeString} onChange={next => next && set(new Date(next).getTime())} />
  );
  return (
    <FormDialog title="Choose dates" submitLabel="Show" onClose={onClose} onSubmit={async () => {
      if (to - from < 60_000) throw new Error('The end must be at least a minute after the start.');
      if (from > Date.now()) throw new Error('The start is in the future.');
      onChange({from, to});
    }}>
      <FormLayout direction="horizontal">
        {input('From', from, setFrom)}
        {input('To', to, setTo)}
      </FormLayout>
    </FormDialog>
  );
}

export default function RangeControl({value, onChange}: {value: Range; onChange: (range: Range) => void}) {
  const [isOpen, setOpen] = useState(false);
  return (
    <HStack gap={2} vAlign="center" wrap="wrap">
      <SegmentedControl label="Time range" size="sm" value={'range' in value ? value.range : ''} onChange={range => onChange({range: range as (typeof RANGES)[number]})}>
        {RANGES.map(range => <SegmentedControlItem key={range} value={range} label={range} />)}
      </SegmentedControl>
      <Button label={'from' in value ? `${when(value.from)} to ${when(value.to)}` : 'Dates'} size="sm" variant="secondary" onClick={() => setOpen(true)} />
      {isOpen && <DatesDialog value={value} onChange={onChange} onClose={() => setOpen(false)} />}
    </HStack>
  );
}
