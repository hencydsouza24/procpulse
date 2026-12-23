import {useState} from 'react';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import FormDialog from '@/components/molecules/FormDialog.tsx';
import {COLORS} from '@/components/molecules/Plot.tsx';
import {useMetrics, useServers} from '@/api/queries.ts';
import type {ChartSpec} from '@/api/types.ts';
import {isOtel, lineLabel} from '@/lib/format.ts';

const BUILT_IN = [{value: 'cpu', label: 'CPU'}, {value: 'memory', label: 'Memory'}, {value: 'restarts', label: 'Restarts'}];
const STYLES = [{value: 'line', label: 'Lines'}, {value: 'area', label: 'Filled areas'}];

export default function ChartForm({existing, onSave, onClose}: {existing?: ChartSpec; onSave: (chart: ChartSpec) => Promise<unknown>; onClose: () => void}) {
  const {data: servers = []} = useServers();
  const {data: {series} = {series: []}} = useMetrics();
  const [chart, setChart] = useState<ChartSpec>(existing ?? {title: '', kind: 'line', metric: 'cpu', targets: []});
  const apps = servers.flatMap(s => s.processes.map(p => ({server: s.name, id: p.id, name: p.name, metrics: p.metrics})));
  const custom = [...new Set(apps.flatMap(a => Object.keys(a.metrics)))].sort();
  const reports = (a: (typeof apps)[number]) => !chart.metric.startsWith('custom:') || chart.metric.slice(7) in a.metrics;
  const choices = isOtel(chart.metric)
    ? series.filter(s => `otel:${s.name}` === chart.metric).map(s => ({server: s.service, id: s.id, name: s.labels}))
    : apps.filter(reports);
  const labelOf = lineLabel(chart.metric);
  // Apps already on the chart stay selectable while they are offline.
  const byLabel = new Map([...chart.targets, ...choices].map(({server, id, name}) => [labelOf({server, id, name}), {server, id, name}]));

  const submit = async () => {
    if (!chart.targets.length || chart.targets.length > COLORS.length) throw new Error(`Choose 1 to ${COLORS.length} lines to draw.`);
    await onSave(chart);
  };
  return (
    <FormDialog title={existing ? 'Edit chart' : 'Add chart'} submitLabel="Save chart" onClose={onClose} onSubmit={submit}>
      <FormLayout>
        <TextInput label="Title" value={chart.title} onChange={title => setChart({...chart, title})} />
        <FormLayout direction="horizontal">
          <Selector label="Metric" hasSearch value={chart.metric} onChange={metric => setChart({...chart, metric: metric ?? 'cpu', targets: []})}
            options={[...BUILT_IN, ...custom.map(name => ({value: `custom:${name}`, label: name})),
              ...[...new Set(series.map(s => s.name))].map(name => ({value: `otel:${name}`, label: `${name} (OpenTelemetry)`}))]} />
          <Selector label="Style" options={STYLES} value={chart.kind} onChange={kind => setChart({...chart, kind: kind ?? 'line'})} />
        </FormLayout>
        <MultiSelector label={isOtel(chart.metric) ? 'Apps and labels' : 'Apps'} description={`Up to ${COLORS.length}, drawn on the same chart.`} hasSearch options={[...byLabel.keys()]} value={chart.targets.map(labelOf)}
          onChange={names => setChart({...chart, targets: names.flatMap(name => byLabel.get(name) ?? [])})} />
      </FormLayout>
    </FormDialog>
  );
}
