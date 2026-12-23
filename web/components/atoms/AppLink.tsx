import type {ComponentProps} from 'react';
import {Link} from 'react-router';

/** Every Astryx link renders through this: pages change without a reload, files and other sites load normally. */
export default function AppLink({href = '', to: _to, ...props}: ComponentProps<'a'> & {to?: unknown}) {
  return /^\/(?!\/|api\/|helper\.mjs)/.test(href) ? <Link to={href} {...props} /> : <a href={href} {...props} />;
}
