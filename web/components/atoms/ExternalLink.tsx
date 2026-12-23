import type {ComponentProps} from 'react';

export default function ExternalLink({to: _to, ...props}: ComponentProps<'a'> & {to?: unknown}) {
  return <a {...props} target="_blank" rel="noreferrer" />;
}
