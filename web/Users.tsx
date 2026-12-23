import {useState, type FormEvent} from 'react';
import {HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Button} from '@astryxdesign/core/Button';
import {Table, type TableColumn} from '@astryxdesign/core/Table';
import Page from './Page.tsx';
import Empty from './Empty.tsx';
import {useConfirm} from './useConfirm.tsx';
import {usePoll} from './usePoll.ts';
import {send} from './api.ts';

type User = {name: string; role: string; source: 'password' | 'sso'};

export default function Users({me, onSignedOut}: {me: string; onSignedOut: () => void}) {
  const {data: users, error} = usePoll<User[]>('/api/users', onSignedOut);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('viewer');
  const [failure, setFailure] = useState('');
  const {ask, dialog} = useConfirm();

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setFailure('');
    try {
      await send('POST', '/api/users', {name, password, role});
      setName('');
      setPassword('');
    } catch (e) {
      setFailure((e as Error).message);
    }
  };
  const remove = (user: User) =>
    ask({title: `Delete ${user.name}?`, description: 'They can no longer sign in with this name and password.', actionLabel: 'Delete', onConfirm: () => send('DELETE', '/api/users', {name: user.name}).catch(e => setFailure(e.message))});
  const columns: TableColumn<User>[] = [
    {key: 'name', header: 'Name'},
    {key: 'role', header: 'Role'},
    {key: 'source', header: 'Signs in with', renderCell: user => <Text>{user.source === 'sso' ? 'Single sign-on' : 'Password'}</Text>},
    {
      key: 'actions',
      header: '',
      align: 'end',
      renderCell: user => (user.name === me ? <Text color="secondary">you</Text> : user.source === 'sso' ? <Text color="secondary">set in .env</Text> : <Button label="Delete" size="sm" variant="secondary" onClick={() => remove(user)} />),
    },
  ];

  return (
    <Page title="Users" error={failure || error} intro="Admins control processes and settings, viewers only look. Saving an existing name replaces its password and role. Single sign-on people are set in the server configuration.">
      <form onSubmit={save}>
        <HStack gap={3} vAlign="end" wrap="wrap">
          <TextInput label="Name" value={name} onChange={setName} />
          <TextInput label="Password (12+ characters)" type="password" value={password} onChange={setPassword} />
          <Selector label="Role" options={['viewer', 'admin']} value={role} onChange={v => setRole(v ?? 'viewer')} />
          <Button label="Save user" type="submit" variant="primary" />
        </HStack>
      </form>
      <Table<User> data={users ?? []} columns={columns} idKey="name" emptyState={<Empty isLoading={!users} title="No users yet" />} />
      {dialog}
    </Page>
  );
}
