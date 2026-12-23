import {useOutletContext} from 'react-router';

const depth = (path: string) => path.split('/').length;

/** Opening something moves forward, returning moves back, and menu pages just fade. Nothing moves on the first page. */
export const pageMotion = (before: string | undefined, now: string) =>
  before === undefined ? undefined : depth(now) > depth(before) ? 't-page t-page-forward' : depth(now) < depth(before) ? 't-page t-page-back' : 't-page';

/** The class for the page's content, from the layout around it. */
export const usePageMotion = () => useOutletContext<string | undefined>();
