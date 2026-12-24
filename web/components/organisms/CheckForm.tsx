import {useState} from 'react';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {TextInput} from '@astryxdesign/core/TextInput';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Selector} from '@astryxdesign/core/Selector';
import ChannelFields, {initialChannel, toChannel} from '@/components/molecules/ChannelFields.tsx';
import FormDialog from '@/components/molecules/FormDialog.tsx';
import {useSaveCheck} from '@/api/mutations.ts';
import type {Check} from '@/api/types.ts';

const KINDS = [{value: 'http', label: 'Website or API (HTTP)'}, {value: 'tcp', label: 'Port (TCP)'}];

export default function CheckForm({existing, onClose}: {existing?: Check; onClose: () => void}) {
  const save = useSaveCheck();
  // 0 means off on the server, and shows as an empty field here.
  const [check, setCheck] = useState({
    name: existing?.name ?? '', kind: existing?.kind ?? 'http', target: existing?.target ?? '', interval: existing?.interval ?? 60, timeout: existing?.timeout ?? 10,
    status: existing?.status || null, body: existing?.body ?? '', retries: existing?.retries ?? 1, maxLatency: existing?.maxLatency || null,
    sslDays: existing ? existing.sslDays || null : 14, isPublic: Boolean(existing?.isPublic),
  });
  const [channel, setChannel] = useState(() => initialChannel(existing));
  const isHttp = check.kind === 'http';
  const isSecure = isHttp && check.target.startsWith('https:');
  const submit = () => save.mutateAsync({
    id: existing?.id, ...check, ...toChannel(channel, existing),
    status: (isHttp && check.status) || 0, body: isHttp ? check.body : '', maxLatency: check.maxLatency ?? 0, sslDays: (isSecure && check.sslDays) || 0,
  });

  return (
    <FormDialog title={existing ? 'Edit uptime check' : 'New uptime check'} submitLabel={existing ? 'Save check' : 'Add check'} onSubmit={submit} onClose={onClose}>
      <FormLayout>
        <TextInput label="Name" value={check.name} onChange={name => setCheck({...check, name})} />
        <Selector label="Kind" options={KINDS} value={check.kind} onChange={kind => setCheck({...check, kind: kind ?? 'http'})} />
        <TextInput label={isHttp ? 'URL' : 'Host and port'} placeholder={isHttp ? 'https://example.com/health' : 'db.internal:5432'} value={check.target} onChange={target => setCheck({...check, target})} />
        <FormLayout direction="horizontal">
          <NumberInput label="Check every" min={1} units="seconds" value={check.interval} onChange={interval => setCheck({...check, interval: interval ?? 60})} />
          <NumberInput label="Give up after" min={1} units="seconds" value={check.timeout} onChange={timeout => setCheck({...check, timeout: timeout ?? 10})} />
        </FormLayout>
        <FormLayout direction="horizontal">
          <NumberInput label="Retries before alerting" min={0} value={check.retries} onChange={retries => setCheck({...check, retries: retries ?? 0})} />
          <NumberInput label="Alert when slower than" isOptional min={0} units="ms" value={check.maxLatency} onChange={maxLatency => setCheck({...check, maxLatency})} />
        </FormLayout>
        {isHttp && (
          <FormLayout direction="horizontal">
            <NumberInput label="Expected status" isOptional min={100} placeholder="Below 400" value={check.status} onChange={status => setCheck({...check, status})} />
            <TextInput label="Page must contain" isOptional value={check.body} onChange={body => setCheck({...check, body})} />
          </FormLayout>
        )}
        {isSecure && <NumberInput label="Warn before the certificate expires" isOptional min={0} units="days" value={check.sslDays} onChange={sslDays => setCheck({...check, sslDays})} />}
        <CheckboxInput label="Show on the public status page" description="Anyone can then see its name, state and uptime, but not its address." value={check.isPublic} onChange={isPublic => setCheck({...check, isPublic})} />
      </FormLayout>
      <ChannelFields value={channel} onChange={setChannel} existing={existing} />
    </FormDialog>
  );
}
