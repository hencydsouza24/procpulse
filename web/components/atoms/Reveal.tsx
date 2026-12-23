import {useState, type ReactNode} from 'react';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import {VStack} from '@astryxdesign/core/Stack';

type Props<T> = {data: T | undefined; height: number; hasFailed?: boolean; gap?: 3 | 5; children: (data: T) => ReactNode};

/** A placeholder until the data is there. Content that had to be waited for fades in; content that was ready just shows. */
export default function Reveal<T>({data, height, hasFailed, gap = 5, children}: Props<T>) {
  const [hasWaited] = useState(data === undefined);
  if (data === undefined) return hasFailed ? null : <Skeleton height={height} />;
  return <VStack gap={gap} className={hasWaited ? 't-reveal' : undefined}>{children(data)}</VStack>;
}
