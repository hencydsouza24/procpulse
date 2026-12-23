import {usePrevious} from '@/hooks/usePrevious.ts';
import {tick} from '@/lib/tick.ts';

/** A number that updates by itself: digits that changed roll up or down. Plain spans, because each digit is stacked on the old one. */
export default function LiveNumber({value}: {value: string}) {
  const before = usePrevious(value);
  if (before === undefined) return value;
  const {isUp, slots} = tick(before, value);
  return (
    <span className={isUp ? 't-tick t-tick-up' : 't-tick'}>
      {slots.map(({now, old}, i) =>
        old === undefined ? now : (
          // The value in the key replays the animation at every change.
          <span key={`${i} ${value}`} className="t-tick-slot">
            <span className="t-tick-old" aria-hidden>{old}</span>
            <span className="t-tick-new">{now}</span>
          </span>
        ))}
    </span>
  );
}
