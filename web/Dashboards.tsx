import {useState} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Button} from '@astryxdesign/core/Button';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import Page from './Page.tsx';
import Empty from './Empty.tsx';
import FormDialog from './FormDialog.tsx';
import RangeControl from './RangeControl.tsx';
import {COLORS, Lines, type Values} from './Plot.tsx';
import {useConfirm} from './useConfirm.tsx';
import {usePoll} from './usePoll.ts';
import {send} from './api.ts';
import {bytes, type Server} from './format.ts';

type Target = {server: string; id: number; name: string};
type ChartSpec = {title: string; kind: string; metric: string; targets: Target[]};
type Dashboard = {id: number; name: string; charts: ChartSpec[]};
type Loaded = {id: number; at: number[]; charts: (ChartSpec & {series: Values[]})[]};

const BUILT_IN: Record<string, string> = {cpu: 'CPU', memory: 'Memory', restarts: 'Restarts'};
const format = (metric: string) => (metric === 'cpu' ? (v: number) => `${Math.round(v * 10) / 10}%` : metric === 'memory' ? bytes : (v: number) => v.toLocaleString());
const label = (t: Target) => `${t.name} #${t.id} (${t.server})`;

function ChartForm({servers, initial, onSave, onClose}: {servers: Server[]; initial?: ChartSpec; onSave: (chart: ChartSpec) => Promise<unknown>; onClose: () => void}) {
  const [chart, setChart] = useState<ChartSpec>(initial ?? {title: '', kind: 'line', metric: 'cpu', targets: []});
  const apps = servers.flatMap(s => s.processes.map(p => ({server: s.name, id: p.id, name: p.name, metrics: p.metrics})));
  const custom = [...new Set(apps.flatMap(a => Object.keys(a.metrics)))].sort();
  const reports = (a: (typeof apps)[number]) => !chart.metric.startsWith('custom:') || chart.metric.slice(7) in a.metrics;
  // Apps already on the chart stay selectable even when they are offline now.
  const byLabel = new Map([...chart.targets, ...apps.filter(reports)].map(t => [label(t), {server: t.server, id: t.id, name: t.name}]));
  return (
    <FormDialog title={initial ? 'Edit chart' : 'Add chart'} submitLabel="Save chart" onClose={onClose} onSubmit={async () => {
      if (!chart.targets.length || chart.targets.length > COLORS.length) throw new Error(`Choose 1 to ${COLORS.length} apps.`);
      return onSave(chart);
    }}>
      <FormLayout>
        <TextInput label="Title" value={chart.title} onChange={title => setChart({...chart, title})} />
        <FormLayout direction="horizontal">
          <Selector label="Metric" value={chart.metric} onChange={metric => setChart({...chart, metric: metric ?? 'cpu', targets: []})}
            options={[...Object.entries(BUILT_IN).map(([value, name]) => ({value, label: name})), ...custom.map(name => ({value: `custom:${name}`, label: name}))]} />
          <Selector label="Style" options={[{value: 'line', label: 'Lines'}, {value: 'area', label: 'Filled areas'}]} value={chart.kind} onChange={kind => setChart({...chart, kind: kind ?? 'line'})} />
        </FormLayout>
        <MultiSelector label="Apps" description={`Up to ${COLORS.length}, drawn on the same chart.`} hasSearch options={[...byLabel.keys()]} value={chart.targets.map(label)}
          onChange={names => setChart({...chart, targets: names.map(name => byLabel.get(name)!)})} />
      </FormLayout>
    </FormDialog>
  );
}

function NameForm({initial, onSave, onClose}: {initial: string; onSave: (name: string) => Promise<unknown>; onClose: () => void}) {
  const [name, setName] = useState(initial);
  return (
    <FormDialog title={initial ? 'Rename dashboard' : 'New dashboard'} submitLabel="Save" onSubmit={() => onSave(name)} onClose={onClose}>
      <TextInput label="Name" value={name} onChange={setName} />
    </FormDialog>
  );
}

export default function Dashboards({id, isAdmin, onSignedOut}: {id?: number; isAdmin: boolean; onSignedOut: () => void}) {
  const {data: list, error} = usePoll<Dashboard[]>('/api/dashboards', onSignedOut);
  const {data: servers} = usePoll<Server[]>('/api/servers', onSignedOut, 10_000);
  const [range, setRange] = useState('1h');
  const [version, setVersion] = useState(0);
  const [naming, setNaming] = useState<'new' | 'rename'>();
  const [editing, setEditing] = useState<number | 'new'>();
  const [failure, setFailure] = useState('');
  const {ask, dialog} = useConfirm();
  const current = list?.find(d => d.id === id) ?? list?.[0];
  const {data: loaded} = usePoll<Loaded>(`/api/dashboard?id=${current?.id ?? 0}&range=${range}&v=${version}`, onSignedOut, 30_000);

  const save = async (change: {id?: number; name: string; charts: ChartSpec[]}) => {
    const saved = await send<{id: number}>('POST', '/api/dashboards', change);
    location.hash = `#/dashboards/${saved.id}`;
    setVersion(v => v + 1);
  };
  const setCharts = (charts: ChartSpec[]) => save({id: current!.id, name: current!.name, charts});
  const remove = (i: number) => ask({
    title: `Remove "${current!.charts[i].title}"?`, description: 'Only the chart goes away. The recorded data stays.', actionLabel: 'Remove',
    onConfirm: () => setCharts(current!.charts.filter((_, n) => n !== i)).catch(e => setFailure(e.message)),
  });
  const removeDashboard = () => ask({
    title: `Delete "${current!.name}"?`, description: 'It disappears for everyone. The recorded data stays.', actionLabel: 'Delete',
    onConfirm: () => send('DELETE', '/api/dashboards', {id: current!.id}).then(() => (location.hash = '#/dashboards')).catch(e => setFailure(e.message)),
  });

  return (
    <Page title="Dashboards" error={failure || error} intro="Charts you choose, shared with everyone who can sign in.">
      <HStack gap={3} hAlign="between" vAlign="end" wrap="wrap">
        <HStack gap={2} vAlign="end" wrap="wrap">
          {current && <Selector label="Dashboard" options={list!.map(d => ({value: String(d.id), label: d.name}))} value={String(current.id)} onChange={value => (location.hash = `#/dashboards/${value}`)} />}
          {isAdmin && current && <Button label="Rename" variant="secondary" onClick={() => setNaming('rename')} />}
          {isAdmin && current && <Button label="Delete" variant="secondary" onClick={removeDashboard} />}
          {isAdmin && <Button label="New dashboard" variant={current ? 'secondary' : 'primary'} onClick={() => setNaming('new')} />}
        </HStack>
        {current && (
          <HStack gap={2} vAlign="end">
            <RangeControl value={range} onChange={setRange} />
            {isAdmin && <Button label="Add chart" variant="primary" onClick={() => setEditing('new')} />}
          </HStack>
        )}
      </HStack>
      {!current && <Empty isLoading={!list} title="No dashboards yet" description={isAdmin ? 'Create one, then add charts for the apps you care about.' : 'An admin can create one.'} />}
      {current && !current.charts.length && <Empty isLoading={false} title="No charts yet" description={isAdmin ? 'Add a chart to compare a metric across apps.' : 'An admin can add charts.'} />}
      {current && current.charts.length > 0 && !loaded && <Skeleton height={240} />}
      {current && loaded?.id === current.id && (
        <Grid columns={{minWidth: 360}} gap={3}>
          {loaded.charts.map((c, i) => (
            <Lines key={`${i} ${c.title}`} title={c.title} at={loaded.at} isArea={c.kind === 'area'} format={format(c.metric)}
              series={c.targets.map((t, n) => ({name: label(t), values: c.series[n]}))}
              actions={isAdmin && (
                <HStack gap={1}>
                  <Button label="Edit" size="sm" variant="ghost" onClick={() => setEditing(i)} />
                  <Button label="Remove" size="sm" variant="ghost" onClick={() => remove(i)} />
                </HStack>
              )} />
          ))}
        </Grid>
      )}
      {naming && <NameForm initial={naming === 'rename' ? current!.name : ''} onClose={() => setNaming(undefined)}
        onSave={name => save(naming === 'rename' ? {id: current!.id, name, charts: current!.charts} : {name, charts: []})} />}
      {editing !== undefined && current && (
        <ChartForm servers={servers ?? []} initial={editing === 'new' ? undefined : current.charts[editing]} onClose={() => setEditing(undefined)}
          onSave={chart => setCharts(editing === 'new' ? [...current.charts, chart] : current.charts.map((c, i) => (i === editing ? chart : c)))} />
      )}
      {dialog}
    </Page>
  );
}
