import {useParams} from 'react-router';
import {parseAsStringLiteral, useQueryState} from 'nuqs';
import {Layout, LayoutContent} from '@astryxdesign/core/Layout';
import {TabList, Tab} from '@astryxdesign/core/TabList';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Link} from '@astryxdesign/core/Link';
import {Banner} from '@astryxdesign/core/Banner';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import LiveNumber from '@/components/atoms/LiveNumber.tsx';
import LiveStatus from '@/components/atoms/LiveStatus.tsx';
import Controls from '@/components/organisms/Controls.tsx';
import EventList from '@/components/organisms/EventList.tsx';
import LogView from '@/components/organisms/LogView.tsx';
import ProcessCharts from '@/components/organisms/ProcessCharts.tsx';
import ProcessSettings from '@/components/organisms/ProcessSettings.tsx';
import {errorOf} from '@/api/client.ts';
import {useIsAdmin, useProcess} from '@/api/queries.ts';
import {usePageMotion} from '@/hooks/usePageMotion.ts';
import {useRange} from '@/hooks/useRange.ts';
import {appHref, uptime, versionLabel} from '@/lib/format.ts';

const TABS = ['charts', 'logs', 'events', 'settings'] as const;

function Detail({server, id}: {server: string; id: number}) {
  const isAdmin = useIsAdmin();
  const [range, setRange] = useRange();
  const [chosen, setTab] = useQueryState('tab', parseAsStringLiteral(TABS).withDefault('charts'));
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const query = useProcess(server, id, range);
  const error = errorOf(query);
  const {data} = query;
  if (!data) return error ? <Banner status="error" title={error} /> : <Skeleton height={320} />;

  const {process: p, online, hasHelper} = data;
  const state = online ? p.status : 'server offline';
  const canConfigure = isAdmin && online && hasHelper;
  // A shared link can name a tab this person does not have.
  const tab = chosen === 'settings' && !canConfigure ? 'charts' : chosen;
  return (
    <>
      {error && <Banner status="error" title={error} />}
      <HStack gap={2} vAlign="center">
        <LiveStatus variant={state === 'online' ? 'success' : 'error'} label={state} />
        <Heading level={1}>{p.name}</Heading>
        <Text color="secondary">{state} on {server}</Text>
      </HStack>
      {isAdmin && online && <Controls server={server} process={p} hasHelper={hasHelper} />}
      <MetadataList columns={isNarrow ? 'single' : 3}>
        <MetadataListItem label="Uptime">{uptime(p)}</MetadataListItem>
        <MetadataListItem label="Restarts"><LiveNumber value={String(p.restarts)} /></MetadataListItem>
        <MetadataListItem label="PM2 id">{p.id}</MetadataListItem>
        <MetadataListItem label="Mode">{p.mode}</MetadataListItem>
        <MetadataListItem label="Script">{p.script}</MetadataListItem>
        <MetadataListItem label="Interpreter">{p.interpreter}</MetadataListItem>
        {p.environment && <MetadataListItem label="Environment">{p.environment}</MetadataListItem>}
        {p.version && <MetadataListItem label="Version">{versionLabel(p.version)}</MetadataListItem>}
        <MetadataListItem label="App"><Link href={appHref(p.name)}>All instances</Link></MetadataListItem>
      </MetadataList>
      <TabList value={tab} onChange={value => void setTab(value as (typeof TABS)[number])} hasDivider>
        <Tab value="charts" label="Charts" />
        <Tab value="logs" label="Logs" />
        <Tab value="events" label="Events" />
        {canConfigure ? <Tab value="settings" label="Settings" /> : null}
      </TabList>
      {tab === 'charts' && <ProcessCharts detail={data} range={range} onRange={setRange} />}
      {tab === 'logs' && <LogView server={server} id={id} />}
      {tab === 'events' && <EventList events={data.events} hasStacks />}
      {tab === 'settings' && <ProcessSettings server={server} id={id} name={p.name} />}
    </>
  );
}

export default function ProcessDetail() {
  const {server = '', id = ''} = useParams();
  return (
    <Layout
      height="fill"
      content={
        <LayoutContent role="main" padding={4} className={usePageMotion()}>
          <VStack gap={4}>
            <Link href="/">Back to overview</Link>
            <Detail key={`${server}/${id}`} server={server} id={Number(id)} />
          </VStack>
        </LayoutContent>
      }
    />
  );
}
