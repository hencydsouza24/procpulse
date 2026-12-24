import {useState} from 'react';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Text, Heading} from '@astryxdesign/core/Text';
import {Link} from '@astryxdesign/core/Link';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {List, ListItem} from '@astryxdesign/core/List';
import {Button} from '@astryxdesign/core/Button';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import Page from '@/components/templates/Page.tsx';
import Empty from '@/components/atoms/Empty.tsx';
import LogView from '@/components/organisms/LogView.tsx';
import {errorOf} from '@/api/client.ts';
import {useIsAdmin, useIssues, useProfiles} from '@/api/queries.ts';
import type {Profile} from '@/api/types.ts';
import {bytes, dateTime, processHref} from '@/lib/format.ts';

export default function Errors() {
  const isAdmin = useIsAdmin();
  const isNarrow = useMediaQuery('(max-width: 900px)');
  const issueQuery = useIssues();
  const profileQuery = useProfiles();
  const issues = issueQuery.data;
  const profiles = profileQuery.data;
  // One thing open at a time: "stack:<error>" or "logs:<error>".
  const [open, setOpen] = useState('');
  const toggle = (label: string, key: string) => (
    <Button label={label} size="sm" variant="secondary" aria-expanded={open === key} onClick={() => setOpen(open === key ? '' : key)} />
  );
  const columns: TableColumn<Profile>[] = [
    {key: 'process', header: 'Process', width: proportional(1, {minWidth: 110})},
    {key: 'server', header: 'Server', width: proportional(1, {minWidth: 120})},
    {key: 'type', header: 'Kind', width: pixel(80), renderCell: p => <Text>{p.type === 'cpuprofile' ? 'CPU' : 'Heap'}</Text>},
    {key: 'size', header: 'Size', align: 'end', width: pixel(90), renderCell: p => <Text hasTabularNumbers>{bytes(p.size)}</Text>},
    {key: 'at', header: 'Recorded', width: isNarrow ? proportional(1, {minWidth: 110}) : pixel(190), renderCell: p => <Text>{dateTime(p.at)}</Text>},
    ...(isAdmin ? [{key: 'actions', header: '', align: 'end' as const, width: pixel(90), renderCell: (p: Profile) => <Button label="Open" size="sm" variant="secondary" href={`/profiles/${p.id}`} />}] : []),
  ];

  return (
    <Page title="Errors and profiles" error={errorOf(issueQuery, profileQuery)}>
      {issues?.length ? (
        <List hasDividers>
          {issues.map(issue => (
            <ListItem
              key={issue.fingerprint}
              label={
                <VStack gap={2}>
                  <HStack gap={3} hAlign="between" vAlign="start" wrap="wrap">
                    <VStack gap={1}>
                      <Text weight="semibold">{issue.message}</Text>
                      <HStack gap={2} wrap="wrap">
                        <Link href={processHref(issue.server, issue.processId)}>{issue.process}</Link>
                        <Text type="supporting" color="secondary">
                          {issue.server} · {issue.count === 1 ? 'once' : `${issue.count.toLocaleString()} times`} · last {dateTime(issue.last)}{issue.count > 1 ? ` · first ${dateTime(issue.first)}` : ''}
                        </Text>
                      </HStack>
                    </VStack>
                    <HStack gap={2}>
                      {issue.stack && toggle('Stack trace', `stack:${issue.fingerprint}`)}
                      {toggle('Logs before it', `logs:${issue.fingerprint}`)}
                    </HStack>
                  </HStack>
                  {open === `stack:${issue.fingerprint}` && issue.stack && <CodeBlock code={issue.stack} size="sm" isWrapped width="100%" />}
                  {open === `logs:${issue.fingerprint}` && <LogView server={issue.server} id={issue.processId} until={issue.last} />}
                </VStack>
              }
            />
          ))}
        </List>
      ) : (
        <Empty isLoading={!issues} title="No exceptions recorded" description="Crashes show up here. To report errors your code catches, add @pm2/io to the app." />
      )}
      <VStack gap={3}>
        <Heading level={2}>Profiles</Heading>
        <Table<Profile>
          data={profiles ?? []}
          columns={columns.filter(c => !isNarrow || !['server', 'size'].includes(c.key))}
          idKey="id"
          density="compact"
          emptyState={<Empty isLoading={!profiles} title="No profiles yet" description="Record a CPU or heap profile from a process page, under More." />}
        />
      </VStack>
    </Page>
  );
}
