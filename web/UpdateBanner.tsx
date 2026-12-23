import {useState} from 'react';
import {Banner} from '@astryxdesign/core/Banner';
import {Link} from '@astryxdesign/core/Link';

export const REPO = 'https://github.com/hencydsouza24/procpulse';
const DISMISSED = 'procpulse:dismissed-update';

/** Dismissing hides this version only: the next release shows again. */
export default function UpdateBanner({current, latest}: {current: string; latest: string}) {
  const [isHidden, setHidden] = useState(() => localStorage.getItem(DISMISSED) === latest);
  if (isHidden) return null;
  return (
    <Banner status="info" container="section" title={`Procpulse ${latest} is out. You are on ${current}.`}
      endContent={<Link href={`${REPO}/releases/tag/v${latest}`} isExternalLink>See what is new</Link>}
      isDismissable dismissLabel="Hide until the next release"
      onDismiss={() => {
        localStorage.setItem(DISMISSED, latest);
        setHidden(true);
      }} />
  );
}
