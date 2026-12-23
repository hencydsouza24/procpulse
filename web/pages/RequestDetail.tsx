import {useParams} from 'react-router';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Link} from '@astryxdesign/core/Link';
import {VStack} from '@astryxdesign/core/Stack';
import {Heading, Text} from '@astryxdesign/core/Text';
import Reveal from '@/components/atoms/Reveal.tsx';
import Waterfall from '@/components/organisms/Waterfall.tsx';
import Page from '@/components/templates/Page.tsx';
import {errorOf} from '@/api/client.ts';
import {useLogs, useTrace} from '@/api/queries.ts';
import {clock, dateTime, millis} from '@/lib/format.ts';
import {withoutTraceIds} from '@/lib/trace.ts';

export default function RequestDetail() {
  const id = useParams().id ?? '';
  const query = useTrace(id);
  const {data} = query;
  // Any log line that names this trace, from every app.
  const {data: lines} = useLogs({q: id, limit: 200});
  return (
    <Page title={data?.name ?? 'Request'} intro={data && `${data.service}, ${dateTime(data.at)}. Took ${millis(data.duration)}${data.failed ? ' and failed' : ''}.`} error={errorOf(query)}>
      <Link href="/requests">Back to requests</Link>
      <Reveal data={data} height={320} hasFailed={Boolean(query.error)}>{trace => <Waterfall spans={trace.spans} />}</Reveal>
      {data && data.steps > data.spans.length && <Text color="secondary">Showing {data.spans.length} of {data.steps.toLocaleString()} steps.</Text>}
      {data && lines && (
        <VStack gap={3}>
          <Heading level={2}>Its log lines</Heading>
          {lines.length ? (
            <CodeBlock code={lines.map(l => `${clock(l.at)} ${l.process} ${l.stream === 'err' ? 'ERR ' : ''}${withoutTraceIds(l.line)}`).join('\n')} hasLanguageLabel={false} size="sm" width="100%" isWrapped />
          ) : (
            <Text color="secondary">None. Lines appear here when the app's logger adds the trace ID to them, which OpenTelemetry does for Winston, Pino and Bunyan.</Text>
          )}
        </VStack>
      )}
    </Page>
  );
}
