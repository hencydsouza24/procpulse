import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';

export default function RangeControl({value, onChange}: {value: string; onChange: (range: string) => void}) {
  return (
    <SegmentedControl label="Time range" size="sm" value={value} onChange={onChange}>
      {['1h', '24h', '7d', '30d'].map(range => <SegmentedControlItem key={range} value={range} label={range} />)}
    </SegmentedControl>
  );
}
