import type {ComponentProps} from 'react';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {usePrevious} from '@/hooks/usePrevious.ts';

/** A status that can change while you watch: the dot pops when it does. */
export default function LiveStatus(props: ComponentProps<typeof StatusDot>) {
  const hasChanged = usePrevious(props.variant) !== undefined;
  return <StatusDot key={props.variant} className={hasChanged ? 't-pop' : undefined} {...props} />;
}
