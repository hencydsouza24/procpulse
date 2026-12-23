import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Link} from '@astryxdesign/core/Link';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {List, ListItem} from '@astryxdesign/core/List';
import {Button} from '@astryxdesign/core/Button';
import Page from './Page.tsx';
import {LogView} from './Logs.tsx';
import {usePoll} from './usePoll.ts';
import {bytes, processHref} from './format.ts';

type Issue = {fingerprint: string; count: number; first: number; last: number; server: string; process: string; processId: number; message: string; stack?: string};
type Profile = {id: number; at: number; server: string; process: string; type: string; size: number};

export default function Errors({isAdmin, onSignedOut}: {isAdmin: boolean; onSignedOut: () => void}) {
  const {data: issues = [], error} = usePoll<Issue[]>('/api/issues', onSignedOut);
  const {data: profiles = []} = usePoll<Profile[]>('/api/profiles', onSignedOut);
  const [open, setOpen] = useState('');
  const when = (at: number) => new Date(at).toLocaleString();

  return (
    <Page title="Errors and profiles" error={error}>
      {!issues.length && <Text color="secondary">No exceptions recorded. Apps need @pm2/io to report caught errors.</Text>}
      <List hasDividers>
        {issues.map(issue => (
          <ListItem
            key={issue.fingerprint}
            label={
              <VStack gap={1}>
                <HStack gap={2} vAlign="center">
                  <Link href={processHref(issue.server, issue.processId)}>{issue.process}</Link>
                  <Text type="supporting" color="secondary">
                    {issue.server} · {issue.count} times · first {when(issue.first)} · last {when(issue.last)}
                  </Text>
                </HStack>
                <Text>{issue.message}</Text>
                {issue.stack && <CodeBlock code={issue.stack} isWrapped width="100%" />}
                <HStack>
                  <Button
                    label={open === issue.fingerprint ? 'Hide logs' : 'Logs before the last one'}
                    variant="ghost"
                    onClick={() => setOpen(open === issue.fingerprint ? '' : issue.fingerprint)}
                  />
                </HStack>
                {open === issue.fingerprint && <LogView server={issue.server} id={issue.processId} until={issue.last} onSignedOut={onSignedOut} />}
              </VStack>
            }
          />
        ))}
      </List>
      <List hasDividers header={<Text weight="bold">Profiles</Text>}>
        {profiles.map(p => (
          <ListItem
            key={p.id}
            label={`${p.process} on ${p.server}, ${p.type}, ${bytes(p.size)}, ${when(p.at)}`}
            endContent={isAdmin ? <Button label="Download" variant="ghost" onClick={() => location.assign(`/api/profile?id=${p.id}`)} /> : undefined}
          />
        ))}
      </List>
    </Page>
  );
}
