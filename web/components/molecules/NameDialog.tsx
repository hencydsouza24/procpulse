import {useState} from 'react';
import {TextInput} from '@astryxdesign/core/TextInput';
import FormDialog from './FormDialog.tsx';

export default function NameDialog({title, initial = '', onSave, onClose}: {title: string; initial?: string; onSave: (name: string) => Promise<unknown>; onClose: () => void}) {
  const [name, setName] = useState(initial);
  return (
    <FormDialog title={title} submitLabel="Save" onSubmit={() => onSave(name)} onClose={onClose}>
      <TextInput label="Name" value={name} onChange={setName} />
    </FormDialog>
  );
}
