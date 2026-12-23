import {useState, type FormEvent} from 'react';
import {HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Button} from '@astryxdesign/core/Button';
import {Table, type TableColumn} from '@astryxdesign/core/Table';
import Page from './Page.tsx';
import {usePoll} from './usePoll.ts';
import {send} from './api.ts';

type User = {name: string; role: string; source: 'password' | 'sso'};

export default function Users({me, onSignedOut}: {me: string; onSignedOut: () => void}) {
  const {data: users = [], error} = usePoll<User[]>('/api/users', onSignedOut);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('viewer');
  const [failure, setFailure] = useState('');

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
  const remove = async (user: User) => {
    if (!confirm(`Delete ${user.name}?`)) return;
    await send('DELETE', '/api/users', {name: user.name}).catch(e => setFailure(e.message));
  };
  const columns: TableColumn<User>[] = [
    {key: 'name', header: 'Name'},
    {key: 'role', header: 'Role'},
    {key: 'source', header: 'Signs in with', renderCell: user => <Text>{user.source === 'sso' ? 'Single sign-on' : 'Password'}</Text>},
    {
      key: 'actions',
      header: '',
      align: 'end',
      renderCell: user => (user.name === me ? <Text color="secondary">you</Text> : user.source === 'sso' ? <Text color="secondary">set in .env</Text> : <Button label="Delete" variant="ghost" onClick={() => remove(user)} />),
    },
  ];

  return (
    <Page title="Users" error={failure || error}>
      <Text>Both kinds have the same rights. Saving an existing name replaces its password and role. Single sign-on people are set in the server configuration.</Text>
      <form onSubmit={save}>
        <HStack gap={3} vAlign="end" wrap="wrap">
          <TextInput label="Name" value={name} onChange={setName} />
          <TextInput label="Password (12+ characters)" type="password" value={password} onChange={setPassword} />
          <Selector label="Role" options={['viewer', 'admin']} value={role} onChange={v => setRole(v ?? 'viewer')} />
          <Button label="Save user" type="submit" variant="primary" />
        </HStack>
      </form>
      <Table<User> data={users} columns={columns} idKey="name" />
    </Page>
  );
}
