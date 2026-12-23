import {Banner} from '@astryxdesign/core/Banner';
import {Link} from '@astryxdesign/core/Link';
import {REPO} from '@/lib/repo.ts';
import {usePreferences} from '@/stores/preferences.ts';

/** Dismissing hides this version only: the next release shows again. */
export default function UpdateBanner({current, latest}: {current: string; latest: string}) {
  const {dismissedUpdate, dismissUpdate} = usePreferences();
  if (dismissedUpdate === latest) return null;
  return (
    <Banner status="info" container="section" title={`Procpulse ${latest} is out. You are on ${current}.`}
      endContent={<Link href={`${REPO}/releases/tag/v${latest}`} isExternalLink>See what is new</Link>}
      isDismissable dismissLabel="Hide until the next release" onDismiss={() => dismissUpdate(latest)} />
  );
}
