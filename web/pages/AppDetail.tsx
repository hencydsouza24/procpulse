import {useParams} from 'react-router';
import {parseAsArrayOf, parseAsString, useQueryState} from 'nuqs';
import {HStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Link} from '@astryxdesign/core/Link';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import Reveal from '@/components/atoms/Reveal.tsx';
import {COLORS, Lines} from '@/components/molecules/Plot.tsx';
import RangeControl from '@/components/molecules/RangeControl.tsx';
import Page from '@/components/templates/Page.tsx';
import {errorOf} from '@/api/client.ts';
import {useApp} from '@/api/queries.ts';
import {useRange} from '@/hooks/useRange.ts';
import {formatMetric, metricLabel, versionLabel} from '@/lib/format.ts';

const label = (i: {server: string; id: number}) => `${i.server} #${i.id}`;
/** How the server names an instance in an address. */
const keyOf = (i: {server: string; id: number}) => encodeURIComponent(`${i.server}/${i.id}`);

export default function AppDetail() {
  const {name = ''} = useParams();
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const [range, setRange] = useRange();
  const [chosen, setChosen] = useQueryState('instances', parseAsArrayOf(parseAsString).withDefault([]));
  const query = useApp(name, range, chosen);
  const app = query.data;

  return (
    <Page title={name} error={errorOf(query)}>
      <Link href="/apps">Back to apps</Link>
      <Reveal data={app} height={320} hasFailed={Boolean(query.error)}>{app => (
        <>
          <MetadataList columns={isNarrow ? 'single' : 4}>
            <MetadataListItem label="Online">{app.instances.filter(i => i.status === 'online').length} of {app.instances.length}</MetadataListItem>
            <MetadataListItem label="Errors 1h · 24h · 7d">{app.errors.hour} · {app.errors.day} · {app.errors.week}</MetadataListItem>
            <MetadataListItem label="Environment">{app.environments.join(', ') || '-'}</MetadataListItem>
            <MetadataListItem label="Version">{app.versions.map(versionLabel).join(', ') || '-'}</MetadataListItem>
          </MetadataList>
          <HStack gap={3} hAlign="between" vAlign="end" wrap="wrap">
            {app.instances.length > 1 && (
              <MultiSelector label="Instances" description={`Up to ${COLORS.length}, one line each.`} options={app.instances.map(label)} value={app.shown.map(label)}
                onChange={names => void setChosen(app.instances.filter(i => names.includes(label(i))).slice(0, COLORS.length).map(keyOf))} />
            )}
            <RangeControl value={range} onChange={setRange} />
          </HStack>
          <Grid columns={{minWidth: 340}} gap={3}>
            {Object.entries(app.metrics).map(([metric, series]) => (
              <Lines key={metric} title={metricLabel(metric)} at={app.at} format={formatMetric(metric)}
                series={app.shown.map((instance, i) => ({name: label(instance), values: series[i]}))} />
            ))}
          </Grid>
        </>
      )}</Reveal>
    </Page>
  );
}
