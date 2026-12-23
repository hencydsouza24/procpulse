import {useState} from 'react';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {TextInput} from '@astryxdesign/core/TextInput';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Selector} from '@astryxdesign/core/Selector';
import Channel, {NO_CHANNEL, toChannel} from './Channel.tsx';
import FormDialog from './FormDialog.tsx';
import {send} from './api.ts';

const KINDS = [{value: 'http', label: 'Website or API (HTTP)'}, {value: 'tcp', label: 'Port (TCP)'}];

export default function CheckForm({hasEmail, onClose}: {hasEmail: boolean; onClose: () => void}) {
  const [check, setCheck] = useState({name: '', kind: 'http', target: '', interval: 60, timeout: 10, status: null as number | null, body: '', retries: 1, maxLatency: null as number | null, sslDays: 14 as number | null});
  const [channel, setChannel] = useState(NO_CHANNEL);
  const isHttp = check.kind === 'http';
  const isSecure = isHttp && check.target.startsWith('https:');
  const save = () => send('POST', '/api/checks', {
    ...check, ...toChannel(channel),
    status: (isHttp && check.status) || 0, body: isHttp ? check.body : '', maxLatency: check.maxLatency ?? 0, sslDays: (isSecure && check.sslDays) || 0,
  });

  return (
    <FormDialog title="New uptime check" submitLabel="Add check" onSubmit={save} onClose={onClose}>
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
      </FormLayout>
      <Channel value={channel} onChange={setChannel} hasEmail={hasEmail} />
    </FormDialog>
  );
}
