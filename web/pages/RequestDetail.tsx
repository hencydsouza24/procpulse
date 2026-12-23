import {useParams} from 'react-router';
import {Link} from '@astryxdesign/core/Link';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import {Text} from '@astryxdesign/core/Text';
import Waterfall from '@/components/organisms/Waterfall.tsx';
import Page from '@/components/templates/Page.tsx';
import {errorOf} from '@/api/client.ts';
import {useTrace} from '@/api/queries.ts';
import {dateTime, millis} from '@/lib/format.ts';

export default function RequestDetail() {
  const query = useTrace(useParams().id ?? '');
  const {data} = query;
  return (
    <Page title={data?.name ?? 'Request'} intro={data && `${data.service}, ${dateTime(data.at)}. Took ${millis(data.duration)}${data.failed ? ' and failed' : ''}.`} error={errorOf(query)}>
      <Link href="/requests">Back to requests</Link>
      {data ? <Waterfall spans={data.spans} /> : !query.error && <Skeleton height={320} />}
      {data && data.steps > data.spans.length && <Text color="secondary">Showing {data.spans.length} of {data.steps.toLocaleString()} steps.</Text>}
    </Page>
  );
}
