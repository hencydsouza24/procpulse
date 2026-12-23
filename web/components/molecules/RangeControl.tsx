import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {RANGES, type Range} from '@/hooks/useRange.ts';

export default function RangeControl({value, onChange}: {value: Range; onChange: (range: Range) => void}) {
  return (
    <SegmentedControl label="Time range" size="sm" value={value} onChange={range => onChange(range as Range)}>
      {RANGES.map(range => <SegmentedControlItem key={range} value={range} label={range} />)}
    </SegmentedControl>
  );
}
