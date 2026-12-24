import {useEffect} from 'react';
import {Layout, LayoutContent} from '@astryxdesign/core/Layout';
import {Card} from '@astryxdesign/core/Card';
import {Center} from '@astryxdesign/core/Center';
import {Banner} from '@astryxdesign/core/Banner';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Heading, Text} from '@astryxdesign/core/Text';
import Empty from '@/components/atoms/Empty.tsx';
import LiveStatus from '@/components/atoms/LiveStatus.tsx';
import UptimeStrip, {STRIP_LEGEND} from '@/components/molecules/UptimeStrip.tsx';
import {usePublicStatus} from '@/api/queries.ts';
import {errorOf} from '@/api/client.ts';
import type {PublicStatus} from '@/api/types.ts';
import {percentUp} from '@/lib/format.ts';

const STATES = {
  up: {label: 'Up', variant: 'success'},
  down: {label: 'Down', variant: 'error'},
  paused: {label: 'Not watched right now', variant: 'neutral'},
  waiting: {label: 'Checking', variant: 'neutral'},
} as const;

/** Days are counted in UTC, so they are also named in UTC. */
const day = (at: number) => new Date(at).toLocaleDateString([], {day: 'numeric', month: 'short', timeZone: 'UTC'});

function headline(checks: PublicStatus['checks']) {
  const down = checks.filter(c => c.state === 'down').length;
  if (down) return down === checks.length ? 'Everything is down' : `${down} of ${checks.length} down`;
  return checks.every(c => c.state === 'up') ? 'Everything is up' : 'No problems found';
}

/** Open to everyone, so it shows only what the server says is public. */
export default function Status() {
  const status = usePublicStatus();
  const {data} = status;
  useEffect(() => {
    document.title = data?.checks.length ? `${headline(data.checks)} - Status` : 'Status';
    return () => { document.title = 'Procpulse'; };
  }, [data]);
  const error = errorOf(status);
  return (
    <Layout height="fill" content={
      <LayoutContent role="main" padding={4}>
        <Center axis="horizontal">
          <VStack gap={5} width="100%" maxWidth={760}>
            <Heading level={1}>{data?.checks.length ? headline(data.checks) : 'Status'}</Heading>
            {error && <Banner status="error" title={error} />}
            {!data?.checks.length ? !error && <Empty isLoading={!data} title="Nothing to show" description="No checks have been made public." /> : (
              <Card>
                <VStack gap={5}>
                  {data.checks.map((c, i) => (
                    <VStack key={`${c.name} ${i}`} gap={2}>
                      <HStack hAlign="between" vAlign="center" gap={3} wrap="wrap">
                        <Heading level={2}>{c.name}</Heading>
                        <HStack gap={2} vAlign="center">
                          <LiveStatus variant={STATES[c.state].variant} label={STATES[c.state].label} />
                          <Text>{STATES[c.state].label}</Text>
                        </HStack>
                      </HStack>
                      <UptimeStrip at={data.at} values={c.days} format={day} label={`${c.name}: ${c.uptime === null ? 'nothing reported yet' : `up ${percentUp(c.uptime)} of the last ${data.at.length} days`}`} />
                      <HStack hAlign="between" gap={2}>
                        <Text type="supporting" color="secondary">{day(data.at[0])}</Text>
                        <Text type="supporting" color="secondary">{c.uptime === null ? 'Nothing reported yet' : `${percentUp(c.uptime)} up`}</Text>
                        <Text type="supporting" color="secondary">Today</Text>
                      </HStack>
                    </VStack>
                  ))}
                  <Text type="supporting" color="secondary">{STRIP_LEGEND} One bar is one day (UTC).</Text>
                </VStack>
              </Card>
            )}
          </VStack>
        </Center>
      </LayoutContent>
    } />
  );
}
