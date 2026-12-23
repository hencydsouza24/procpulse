import {Skeleton} from '@astryxdesign/core/Skeleton';
import {COLORS, Lines} from '@/components/molecules/Plot.tsx';
import {useMetric} from '@/api/queries.ts';
import type {MetricSeries} from '@/api/types.ts';
import type {Range} from '@/hooks/useRange.ts';
import {formatUnit, peak} from '@/lib/format.ts';
import {distinctLabels} from '@/lib/labels.ts';

/** One metric of one app, a line for each set of labels. The largest win when there are more than fit. */
export default function MetricChart({series, range}: {series: MetricSeries[]; range: Range}) {
  const shown = series.toSorted((a, b) => b.latest - a.latest).slice(0, COLORS.length).sort((a, b) => a.id - b.id);
  const {data} = useMetric(shown.map(s => s.id), range);
  if (!data) return <Skeleton height={240} />;
  const names = distinctLabels(shown.map(s => s.labels));
  // While new lines load, the data is still that of the previous ones.
  const lines = shown.flatMap((s, i) => {
    const values = data.values[data.ids.indexOf(s.id)];
    return values ? [{name: names[i] || s.labels || s.service, values}] : [];
  });
  const [{name, unit, kind}] = series;
  return (
    <Lines title={series.length > shown.length ? `${name}, top ${shown.length} of ${series.length}` : name} at={data.at} series={lines} max={peak(lines)}
      format={formatUnit(unit, kind === 'rate')} />
  );
}
