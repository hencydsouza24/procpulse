import {parseAsInteger, parseAsString, useQueryStates} from 'nuqs';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Grid} from '@astryxdesign/core/Grid';
import {HStack} from '@astryxdesign/core/Stack';
import {Selector} from '@astryxdesign/core/Selector';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import {TextInput} from '@astryxdesign/core/TextInput';
import Empty from '@/components/atoms/Empty.tsx';
import OtelSetup from '@/components/molecules/OtelSetup.tsx';
import RangeControl from '@/components/molecules/RangeControl.tsx';
import MetricChart from '@/components/organisms/MetricChart.tsx';
import Page from '@/components/templates/Page.tsx';
import {errorOf} from '@/api/client.ts';
import {useMetrics} from '@/api/queries.ts';
import {useRange} from '@/hooks/useRange.ts';

const PAGE = 12;
/** What OpenTelemetry measures by itself; an app's own numbers come first. */
const isAutomatic = (name: string) => /^(http|db|dns|rpc|messaging|nodejs|v8js|process|system|jvm|dotnet|go|cpython)\./.test(name);

export default function Metrics() {
  const [range, setRange] = useRange();
  const [{service, find, show}, set] = useQueryStates({service: parseAsString, find: parseAsString.withDefault(''), show: parseAsInteger.withDefault(PAGE)});
  const query = useMetrics();
  const {services = [], series = []} = query.data ?? {};
  const current = service ?? services[0]?.name;
  const wanted = find.trim().toLowerCase();
  const found = series.filter(s => s.service === current && `${s.name} ${s.labels}`.toLowerCase().includes(wanted));
  const metrics = [...new Set(found.map(s => s.name))].sort((a, b) => Number(isAutomatic(a)) - Number(isAutomatic(b)) || a.localeCompare(b));

  return (
    <Page title="Metrics" error={errorOf(query)} intro="Numbers your apps report through OpenTelemetry. Admins can also put them on a dashboard.">
      {!query.data ? !query.error && <Skeleton height={240} /> : !services.length ? <OtelSetup title="No app sends metrics yet" signal="METRICS" /> : (
        <>
          <HStack gap={3} vAlign="end" hAlign="between" wrap="wrap">
            <HStack gap={2} vAlign="end" wrap="wrap">
              <Selector label="App" value={current} onChange={value => void set({service: value ?? null, show: null})} options={services.map(s => ({value: s.name, label: s.name}))} />
              <TextInput label="Find a metric" value={find} onChange={value => void set({find: value || null, show: null})} />
            </HStack>
            <RangeControl value={range} onChange={setRange} />
          </HStack>
          {services.find(s => s.name === current)?.isFull && (
            <Banner status="warning" title="Some metrics of this app are left out" description="It reports more than 200 different combinations of metric and labels. A label holding something like a user ID is the usual cause." />
          )}
          {!metrics.length && <Empty isLoading={false} title="No metric matches" />}
          <Grid columns={{minWidth: 340, repeat: 'fit'}} gap={3}>
            {metrics.slice(0, show).map(name => <MetricChart key={`${current} ${name}`} series={found.filter(s => s.name === name)} range={range} />)}
          </Grid>
          {metrics.length > show && (
            <HStack hAlign="center"><Button label={`Show more (${metrics.length - show} left)`} variant="secondary" onClick={() => void set({show: show + PAGE})} /></HStack>
          )}
        </>
      )}
    </Page>
  );
}
