import {useMemo} from 'react';
import {useNavigate, useParams} from 'react-router';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Heading, Text} from '@astryxdesign/core/Text';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Link} from '@astryxdesign/core/Link';
import {Table, pixel, proportional, type TableColumn} from '@astryxdesign/core/Table';
import Reveal from '@/components/atoms/Reveal.tsx';
import FlameChart, {ORIGINS} from '@/components/organisms/FlameChart.tsx';
import Page from '@/components/templates/Page.tsx';
import {errorOf} from '@/api/client.ts';
import {useDeleteProfile} from '@/api/mutations.ts';
import {useProfileFile, useProfiles} from '@/api/queries.ts';
import {bytes, dateTime} from '@/lib/format.ts';
import {readProfile, type FlameProfile, type Hot} from '@/lib/profile.ts';
import {useConfirm} from '@/stores/confirm.ts';

const TOP = 30;
const milliseconds = (v: number) => `${v.toLocaleString(undefined, {maximumFractionDigits: 1})} ms`;

function Viewer({profile}: {profile: FlameProfile}) {
  const isCpu = profile.unit === 'ms';
  const format = isCpu ? milliseconds : bytes;
  const share = (v: number) => `${format(v)} (${((100 * v) / profile.total).toFixed(1)}%)`;
  const columns: TableColumn<Hot & {key: string}>[] = [
    {key: 'name', header: 'Function', width: proportional(1, {minWidth: 140})},
    {key: 'self', header: 'Itself', align: 'end', width: pixel(150), renderCell: f => <Text hasTabularNumbers>{share(f.self)}</Text>},
    {key: 'total', header: 'With what it calls', align: 'end', width: pixel(160), renderCell: f => <Text hasTabularNumbers>{share(f.total)}</Text>},
    {key: 'origin', header: 'From', width: pixel(110), renderCell: f => <Text>{ORIGINS[f.origin].label}</Text>},
    {key: 'place', header: 'Where', width: proportional(2, {minWidth: 200}), renderCell: f => <Text color="secondary">{f.place || '-'}</Text>},
  ];
  if (!profile.total) return <Banner status="info" title={isCpu ? 'The app was idle the whole time. Record again while it is busy.' : 'Nothing was allocated while this was recorded.'} />;
  return (
    <>
      <Text color="secondary">
        {isCpu ? `Busy for ${milliseconds(profile.total)}, idle for ${milliseconds(profile.idle)}. The chart leaves the idle time out.` : `${bytes(profile.total)} allocated and still in use when it ended, estimated from samples.`}
      </Text>
      <FlameChart profile={profile} format={format} />
      <VStack gap={3}>
        <Heading level={2}>{isCpu ? 'Slowest functions' : 'Functions that hold the most memory'}</Heading>
        <Table data={profile.top.slice(0, TOP).map(f => ({...f, key: `${f.name} ${f.place}`}))} columns={columns} idKey="key" density="compact" dividers="rows" hasHover />
      </VStack>
    </>
  );
}

export default function ProfileDetail() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const list = useProfiles();
  const file = useProfileFile(id);
  const remove = useDeleteProfile();
  const ask = useConfirm(s => s.ask);
  const saved = list.data?.find(p => p.id === id);
  const parsed = useMemo(() => {
    if (file.data === undefined) return;
    try {
      return {profile: readProfile(file.data)};
    } catch (error) {
      return {problem: (error as Error).message};
    }
  }, [file.data]);

  return (
    <Page title={saved ? `${saved.type === 'cpuprofile' ? 'CPU' : 'Heap'} profile of ${saved.process}` : 'Profile'} intro={saved && `${saved.server}, ${dateTime(saved.at)}`} error={errorOf(file, remove)}>
      <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
        <Link href="/errors">Back to errors and profiles</Link>
        {parsed && <HStack gap={2}>
          <Button label="Download" variant="secondary" onClick={() => location.assign(`/api/profile?id=${id}`)} />
          <Button label="Delete" variant="secondary" onClick={() => ask({title: 'Delete this profile?', description: 'It cannot be brought back.', actionLabel: 'Delete', onConfirm: () => remove.mutate({id}, {onSuccess: () => navigate('/errors')})})} />
        </HStack>}
      </HStack>
      <Reveal data={parsed} height={320} hasFailed={Boolean(file.error)}>
        {({profile, problem}) => profile ? <Viewer key={id} profile={profile} /> : <Banner status="error" title={problem} />}
      </Reveal>
    </Page>
  );
}
