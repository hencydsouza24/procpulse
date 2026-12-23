import {TextInput} from '@astryxdesign/core/TextInput';
import {FormLayout} from '@astryxdesign/core/FormLayout';
import {useChannels} from '@/api/queries.ts';

export type Channel = {webhook: string; headerName: string; headerValue: string; email: string; pagerduty: string};
type Existing = {hasWebhook: boolean; hasPagerduty: boolean; email: string};

export const initialChannel = (existing?: Existing): Channel => ({webhook: '', headerName: '', headerValue: '', email: existing?.email ?? '', pagerduty: ''});

/** What the server expects. A secret left empty while editing is left out, which keeps the saved one. */
export const toChannel = ({webhook, headerName, headerValue, email, pagerduty}: Channel, existing?: Existing) => ({
  email,
  ...((webhook || !existing) && {webhook, headers: headerName.trim() ? {[headerName.trim()]: headerValue} : {}}),
  ...((pagerduty || !existing) && {pagerduty}),
});

const KEEP = 'Leave empty to keep the saved one.';

export default function ChannelFields({value, onChange, existing}: {value: Channel; onChange: (value: Channel) => void; existing?: Existing}) {
  const hasEmail = Boolean(useChannels().data?.email);
  return (
    <FormLayout>
      <TextInput label="Webhook address" isOptional type="password" value={value.webhook} onChange={webhook => onChange({...value, webhook})}
        description={existing?.hasWebhook ? KEEP : 'A Slack incoming webhook, or any address that accepts a JSON POST.'} />
      {value.webhook && (
        <FormLayout direction="horizontal">
          <TextInput label="Header name" isOptional placeholder="Authorization" value={value.headerName} onChange={headerName => onChange({...value, headerName})} />
          <TextInput label="Header value" isOptional type="password" value={value.headerValue} onChange={headerValue => onChange({...value, headerValue})} />
        </FormLayout>
      )}
      <TextInput label="Email" isOptional isDisabled={!hasEmail} description={hasEmail ? undefined : 'Set PROCPULSE_SMTP_URL on the server to turn on email.'}
        placeholder="ops@example.com" value={value.email} onChange={email => onChange({...value, email})} />
      <TextInput label="PagerDuty integration key" isOptional type="password" value={value.pagerduty} onChange={pagerduty => onChange({...value, pagerduty})}
        description={existing?.hasPagerduty ? KEEP : 'Opens an incident, and resolves it on recovery.'} />
    </FormLayout>
  );
}
