import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text, Heading} from '@astryxdesign/core/Text';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Link} from '@astryxdesign/core/Link';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {List, ListItem} from '@astryxdesign/core/List';
import {clock, processHref, type MonitorEvent} from './format.ts';

export default function Events({events, hasStacks = false}: {events: MonitorEvent[]; hasStacks?: boolean}) {
  if (!events.length) return <Text color="secondary">No restarts or exceptions seen since the server started.</Text>;
  return (
    <List hasDividers density="compact" header={<Heading level={2}>Events</Heading>}>
      {events.slice(0, 50).map((event, index) => (
        <ListItem
          key={`${event.at}-${index}`}
          label={
            <VStack gap={1}>
              <HStack gap={2} vAlign="center">
                <StatusDot variant={event.type === 'exception' ? 'error' : 'neutral'} label={event.type} />
                <Link href={processHref(event.server, event.processId)}>{event.process}</Link>
                <Text type="supporting" color="secondary">{event.server} · {clock(event.at)}</Text>
              </HStack>
              <Text>{event.type === 'exception' ? event.message : `process ${event.message}`}</Text>
              {hasStacks && event.stack && <CodeBlock code={event.stack} isWrapped width="100%" />}
            </VStack>
          }
        />
      ))}
    </List>
  );
}
