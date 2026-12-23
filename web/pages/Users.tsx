import {useState, type FormEvent} from 'react';
import {HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Selector} from '@astryxdesign/core/Selector';
import {Button} from '@astryxdesign/core/Button';
import {Table, type TableColumn} from '@astryxdesign/core/Table';
import Empty from '@/components/atoms/Empty.tsx';
import Page from '@/components/templates/Page.tsx';
import {errorOf} from '@/api/client.ts';
import {useMe, useUsers} from '@/api/queries.ts';
import {useDeleteUser, useSaveUser} from '@/api/mutations.ts';
import type {User} from '@/api/types.ts';
import {useConfirm} from '@/stores/confirm.ts';

const BLANK = {name: '', password: '', role: 'viewer'};

export default function Users() {
  const {data: me} = useMe();
  const users = useUsers();
  const save = useSaveUser();
  const remove = useDeleteUser();
  const ask = useConfirm(s => s.ask);
  const [form, setForm] = useState(BLANK);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(form, {onSuccess: () => setForm(BLANK)});
  };
  const confirmDelete = ({name}: User) =>
    ask({title: `Delete ${name}?`, description: 'They can no longer sign in with this name and password.', actionLabel: 'Delete', onConfirm: () => remove.mutate({name})});
  const columns: TableColumn<User>[] = [
    {key: 'name', header: 'Name'},
    {key: 'role', header: 'Role'},
    {key: 'source', header: 'Signs in with', renderCell: user => <Text>{user.source === 'sso' ? 'Single sign-on' : 'Password'}</Text>},
    {key: 'actions', header: '', align: 'end', renderCell: user => {
      if (user.name === me?.name) return <Text color="secondary">you</Text>;
      if (user.source === 'sso') return <Text color="secondary">set in .env</Text>;
      return <Button label="Delete" size="sm" variant="secondary" onClick={() => confirmDelete(user)} />;
    }},
  ];

  return (
    <Page title="Users" error={errorOf(save, remove, users)} intro="Admins control processes and settings, viewers only look. Saving an existing name replaces its password and role. Single sign-on people are set in the server configuration.">
      <form onSubmit={submit}>
        <HStack gap={3} vAlign="end" wrap="wrap">
          <TextInput label="Name" value={form.name} onChange={name => setForm({...form, name})} />
          <TextInput label="Password (12+ characters)" type="password" value={form.password} onChange={password => setForm({...form, password})} />
          <Selector label="Role" options={['viewer', 'admin']} value={form.role} onChange={role => setForm({...form, role: role ?? 'viewer'})} />
          <Button label="Save user" type="submit" variant="primary" isLoading={save.isPending} />
        </HStack>
      </form>
      <Table<User> data={users.data ?? []} columns={columns} idKey="name" emptyState={<Empty isLoading={!users.data} title="No users yet" />} />
    </Page>
  );
}
