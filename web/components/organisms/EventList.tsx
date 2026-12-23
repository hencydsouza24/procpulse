import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text, Heading} from '@astryxdesign/core/Text';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Link} from '@astryxdesign/core/Link';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {List, ListItem} from '@astryxdesign/core/List';
import Empty from '@/components/atoms/Empty.tsx';
import type {MonitorEvent} from '@/api/types.ts';
import {clock, processHref} from '@/lib/format.ts';

const isSame = (a: MonitorEvent, b: MonitorEvent) =>
  a.server === b.server && a.processId === b.processId && a.type === b.type && a.message === b.message;

/** Newest first. The same event many times in a row becomes one row with a count. */
export default function EventList({events, hasStacks = false}: {events?: MonitorEvent[]; hasStacks?: boolean}) {
  const groups: {event: MonitorEvent; count: number; since: number}[] = [];
  for (const event of events ?? []) {
    const last = groups.at(-1);
    if (last && isSame(last.event, event)) {
      last.count++;
      last.since = event.at;
    } else groups.push({event, count: 1, since: event.at});
  }
  return (
    <VStack gap={2}>
      <Heading level={2}>Events</Heading>
      {!groups.length && <Empty isLoading={!events} title="Nothing yet" description="Restarts, exceptions, alerts and actions show up here." />}
      <List hasDividers density="compact">
        {groups.slice(0, 50).map(({event, count, since}) => (
          <ListItem
            // The oldest of the group keeps the row in place while its count grows.
            key={`${event.server}/${event.processId}/${since}/${event.message}`}
            label={
              <VStack gap={1}>
                <HStack gap={2} vAlign="center">
                  <StatusDot variant={event.type === 'exception' ? 'error' : event.type === 'alert' ? 'warning' : 'neutral'} label={event.type} />
                  {/* A server, or an app that PM2 does not run, has no process page. */}
                  {event.processId < 0 ? <Text>{event.process}</Text> : <Link href={processHref(event.server, event.processId)}>{event.process}</Link>}
                  <Text type="supporting" color="secondary">{event.server} · {clock(event.at)}</Text>
                </HStack>
                <Text>{event.type === 'event' ? `process ${event.message}` : event.message}</Text>
                {count > 1 && <Text type="supporting" color="secondary">{count} times in a row since {clock(since)}</Text>}
                {hasStacks && event.stack && <CodeBlock code={event.stack} size="sm" isWrapped width="100%" />}
              </VStack>
            }
          />
        ))}
      </List>
    </VStack>
  );
}
