import {TextInput} from '@astryxdesign/core/TextInput';
import {FormLayout} from '@astryxdesign/core/FormLayout';

export type ChannelValue = {webhook: string; email: string; headerName: string; headerValue: string};
export const NO_CHANNEL: ChannelValue = {webhook: '', email: '', headerName: '', headerValue: ''};

/** What the server expects: headers as an object. */
export const toChannel = ({webhook, email, headerName, headerValue}: ChannelValue) => ({
  webhook, email, headers: headerName.trim() ? {[headerName.trim()]: headerValue} : {},
});

export default function Channel({value, onChange, hasEmail}: {value: ChannelValue; onChange: (value: ChannelValue) => void; hasEmail: boolean}) {
  return (
    <FormLayout>
      <TextInput label="Webhook address" type="password" description="A Slack incoming webhook, or any address that accepts a JSON POST." value={value.webhook} onChange={webhook => onChange({...value, webhook})} />
      {value.webhook && (
        <FormLayout direction="horizontal">
          <TextInput label="Header name" isOptional placeholder="Authorization" value={value.headerName} onChange={headerName => onChange({...value, headerName})} />
          <TextInput label="Header value" isOptional type="password" value={value.headerValue} onChange={headerValue => onChange({...value, headerValue})} />
        </FormLayout>
      )}
      <TextInput label="Email" isDisabled={!hasEmail} description={hasEmail ? undefined : 'Set PROCPULSE_SMTP_URL on the server to turn on email.'} placeholder="ops@example.com" value={value.email} onChange={email => onChange({...value, email})} />
    </FormLayout>
  );
}
