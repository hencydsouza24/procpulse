import {useLocation, useNavigate, useParams} from 'react-router';
import {parseAsString, useQueryState} from 'nuqs';
import {HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Button} from '@astryxdesign/core/Button';
import {Selector} from '@astryxdesign/core/Selector';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import Empty from '@/components/atoms/Empty.tsx';
import NameDialog from '@/components/molecules/NameDialog.tsx';
import {Lines} from '@/components/molecules/Plot.tsx';
import RangeControl from '@/components/molecules/RangeControl.tsx';
import ChartForm from '@/components/organisms/ChartForm.tsx';
import Page from '@/components/templates/Page.tsx';
import {errorOf} from '@/api/client.ts';
import {useDashboard, useDashboards, useIsAdmin} from '@/api/queries.ts';
import {useDeleteDashboard, useSaveDashboard} from '@/api/mutations.ts';
import type {ChartSpec} from '@/api/types.ts';
import {useRange} from '@/hooks/useRange.ts';
import {formatMetric, formatUnit, isOtel, lineLabel, peak} from '@/lib/format.ts';
import {useConfirm} from '@/stores/confirm.ts';

export default function Dashboards() {
  const isAdmin = useIsAdmin();
  const {id} = useParams();
  const navigate = useNavigate();
  const {search} = useLocation();
  const [range, setRange] = useRange();
  // Which dialog is open: new, rename, chart-new or chart-2.
  const [open, setOpen] = useQueryState('open', parseAsString);
  const close = () => void setOpen(null);
  const list = useDashboards();
  const current = list.data?.find(d => String(d.id) === id) ?? list.data?.[0];
  const loaded = useDashboard(current?.id, range);
  const shown = loaded.data;
  const save = useSaveDashboard();
  const remove = useDeleteDashboard();
  const ask = useConfirm(s => s.ask);

  const setCharts = (charts: ChartSpec[]) => save.mutateAsync({id: current!.id, name: current!.name, charts});
  const removeChart = (index: number) => ask({
    title: `Remove "${current!.charts[index].title}"?`, description: 'Only the chart goes away. The recorded data stays.', actionLabel: 'Remove',
    onConfirm: () => save.mutate({id: current!.id, name: current!.name, charts: current!.charts.toSpliced(index, 1)}),
  });
  const removeDashboard = () => ask({
    title: `Delete "${current!.name}"?`, description: 'It disappears for everyone. The recorded data stays.', actionLabel: 'Delete',
    onConfirm: () => remove.mutate({id: current!.id}, {onSuccess: () => navigate('/dashboards')}),
  });
  const editing = open?.startsWith('chart-') ? open.slice(6) : undefined;
  const index = Number(editing);

  return (
    <Page title="Dashboards" error={errorOf(save, remove, list, loaded)} intro="Charts you choose, shared with everyone who can sign in.">
      <HStack gap={3} hAlign="between" vAlign="end" wrap="wrap">
        <HStack gap={2} vAlign="end" wrap="wrap">
          {current && <Selector label="Dashboard" options={list.data!.map(d => ({value: String(d.id), label: d.name}))} value={String(current.id)} onChange={value => navigate(`/dashboards/${value}${search}`)} />}
          {isAdmin && current && <Button label="Rename" variant="secondary" onClick={() => void setOpen('rename')} />}
          {isAdmin && current && <Button label="Delete" variant="secondary" onClick={removeDashboard} />}
          {isAdmin && <Button label="New dashboard" variant={current ? 'secondary' : 'primary'} onClick={() => void setOpen('new')} />}
        </HStack>
        {current && (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <RangeControl value={range} onChange={setRange} />
            {isAdmin && <Button label="Add chart" variant="primary" onClick={() => void setOpen('chart-new')} />}
          </HStack>
        )}
      </HStack>
      {!current && <Empty isLoading={!list.data} title="No dashboards yet" description={isAdmin ? 'Create one, then add charts for the apps you care about.' : 'An admin can create one.'} />}
      {current && !current.charts.length && <Empty isLoading={false} title="No charts yet" description={isAdmin ? 'Add a chart to compare a metric across apps.' : 'An admin can add charts.'} />}
      {current && current.charts.length > 0 && (shown?.id === current.id ? (
        <Grid columns={{minWidth: 340, repeat: 'fit'}} gap={3}>
          {shown.charts.map((chart, i) => {
            const series = chart.targets.map((target, n) => ({name: lineLabel(chart.metric)(target), values: chart.series[n]}));
            return (
            <Lines key={`${i} ${chart.title}`} title={chart.title} at={shown.at} isArea={chart.kind === 'area'} series={series}
              {...(isOtel(chart.metric) ? {format: formatUnit(chart.unit, chart.isRate), max: peak(series)} : {format: formatMetric(chart.metric)})}
              actions={isAdmin && (
                <HStack gap={1}>
                  <Button label="Edit" size="sm" variant="ghost" onClick={() => void setOpen(`chart-${i}`)} />
                  <Button label="Remove" size="sm" variant="ghost" onClick={() => removeChart(i)} />
                </HStack>
              )} />
            );
          })}
        </Grid>
      ) : <Skeleton height={240} />)}
      {isAdmin && open === 'new' && (
        <NameDialog title="New dashboard" onClose={close} onSave={async name => {
          const saved = await save.mutateAsync({name, charts: []});
          await navigate(`/dashboards/${saved.id}`);
        }} />
      )}
      {isAdmin && open === 'rename' && current && (
        <NameDialog title="Rename dashboard" initial={current.name} onClose={close} onSave={name => save.mutateAsync({id: current.id, name, charts: current.charts})} />
      )}
      {isAdmin && editing && current && (editing === 'new' || current.charts[index]) && (
        <ChartForm existing={current.charts[index]} onClose={close}
          onSave={chart => setCharts(editing === 'new' ? [...current.charts, chart] : current.charts.with(index, chart))} />
      )}
    </Page>
  );
}
