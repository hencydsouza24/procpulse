import {useState} from 'react';

/** What the value was before it last changed; undefined until it does. */
export function usePrevious<T>(value: T): T | undefined {
  const [seen, setSeen] = useState<{now: T; before?: T}>({now: value});
  if (!Object.is(seen.now, value)) setSeen({now: value, before: seen.now});
  return seen.before;
}
