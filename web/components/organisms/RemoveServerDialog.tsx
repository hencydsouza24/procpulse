import {useState} from 'react';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Text} from '@astryxdesign/core/Text';
import FormDialog from '@/components/molecules/FormDialog.tsx';
import {useRemoveServer} from '@/api/mutations.ts';

export default function RemoveServerDialog({server, onClose}: {server: string; onClose: () => void}) {
  const remove = useRemoveServer();
  const [deleteHistory, setDeleteHistory] = useState(false);
  return (
    <FormDialog title={`Remove ${server}?`} submitLabel="Remove" onClose={onClose} onSubmit={() => remove.mutateAsync({name: server, deleteHistory})}>
      <Text>It leaves every list. If it connects again it comes back, so revoke its key too when it is gone for good.</Text>
      <CheckboxInput label="Also delete its history" description="Charts, logs, events and profiles. This cannot be undone." value={deleteHistory} onChange={setDeleteHistory} />
    </FormDialog>
  );
}
