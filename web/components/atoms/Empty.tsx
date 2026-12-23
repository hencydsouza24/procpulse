import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Skeleton} from '@astryxdesign/core/Skeleton';

/** What an empty table or list shows: a placeholder until the first reply, then what to do next. */
export default function Empty({isLoading, title, description}: {isLoading: boolean; title: string; description?: string}) {
  return isLoading ? <Skeleton height={64} /> : <EmptyState isCompact title={title} description={description} />;
}
