import {Layout, LayoutContent, LayoutPanel} from '@astryxdesign/core/Layout';
import {VStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import EventList from '@/components/organisms/EventList.tsx';
import ProcessTable, {type ProcessRow} from '@/components/organisms/ProcessTable.tsx';
import ServerCard from '@/components/organisms/ServerCard.tsx';
import Trends from '@/components/organisms/Trends.tsx';
import {errorOf} from '@/api/client.ts';
import {useEvents, useIsAdmin, useServers} from '@/api/queries.ts';

export default function Overview() {
  const isAdmin = useIsAdmin();
  const query = useServers();
  const {data: events} = useEvents();
  const isNarrow = useMediaQuery('(max-width: 900px)');
  // Beside the side menu, the full table and the events panel only fit together from 1600px.
  const hasPanel = useMediaQuery('(min-width: 1600px)');

  const servers = query.data ?? [];
  // Anything that is not running comes first; the rest keeps its order.
  const rows = servers
    .flatMap((server): ProcessRow[] => server.processes.map(p => ({...p, key: `${server.name}:${p.id}`, server: server.name, state: server.online ? p.status : 'server offline'})))
    .toSorted((a, b) => Number(a.state === 'online') - Number(b.state === 'online'));
  const down = rows.filter(r => r.state !== 'online').length;
  const error = errorOf(query);

  return (
    <Layout
      height="fill"
      content={
        <LayoutContent role="main" padding={4}>
          <VStack gap={4}>
            <VStack gap={1}>
              <Heading level={1}>Overview</Heading>
              {query.data && (
                <Text color="secondary">
                  {down ? `${down} of ${rows.length} processes not online` : `All ${rows.length} processes online`} · {servers.length} {servers.length === 1 ? 'server' : 'servers'}
                </Text>
              )}
            </VStack>
            {error && <Banner status="error" title={error} />}
            {query.data && !servers.length && (
              <Banner status="info" title={isAdmin ? 'No server connected yet. It takes two commands.' : 'No server connected yet. An admin can add one.'}
                endContent={isAdmin && <Button label="Add a server" size="sm" variant="secondary" href="/servers" />} />
            )}
            {servers.length === 1 ? (
              <ServerCard server={servers[0]} columns={isNarrow ? 2 : 5} />
            ) : (
              <Grid columns={{minWidth: 320}} gap={3}>
                {servers.map(server => <ServerCard key={server.name} server={server} columns={2} />)}
              </Grid>
            )}
            <ProcessTable rows={rows} isLoading={!query.data} isNarrow={isNarrow} isAdmin={isAdmin} />
            <Trends />
            {!hasPanel && <EventList events={events} />}
          </VStack>
        </LayoutContent>
      }
      end={hasPanel ? <LayoutPanel width={340} hasDivider label="Recent events"><EventList events={events} /></LayoutPanel> : undefined}
    />
  );
}
