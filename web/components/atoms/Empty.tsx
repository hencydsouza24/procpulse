import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import {VStack} from '@astryxdesign/core/Stack';

// A table can be wider than a phone: stay in the part that is in view.
const IN_VIEW = {position: 'sticky', left: 0, width: 'min(100%, 100dvw)'} as const;

/** What an empty table or list shows: a placeholder until the first reply, then what to do next. */
export default function Empty({isLoading, title, description}: {isLoading: boolean; title: string; description?: string}) {
  return <VStack style={IN_VIEW}>{isLoading ? <Skeleton height={64} /> : <EmptyState isCompact title={title} description={description} />}</VStack>;
}
