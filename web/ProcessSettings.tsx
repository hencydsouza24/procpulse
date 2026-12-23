import {useEffect, useState, type FormEvent} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import {Text, Heading} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {useConfirm} from './useConfirm.tsx';
import {send} from './api.ts';

type Settings = {memoryMb: number; maxRestarts: number; restartDelay: number; backoff: number; killTimeout: number; cron: string; instances: number; cluster: boolean};

const FIELDS: {key: keyof Settings; label: string}[] = [
  {key: 'memoryMb', label: 'Memory limit, MB (0 = none)'},
  {key: 'maxRestarts', label: 'Max unstable restarts'},
  {key: 'restartDelay', label: 'Restart delay, ms'},
  {key: 'backoff', label: 'Crash backoff, ms (0 = off)'},
  {key: 'killTimeout', label: 'Kill timeout, ms'},
  {key: 'cron', label: 'Scheduled restart (cron)'},
];

export default function ProcessSettings({server, id, name}: {server: string; id: number; name: string}) {
  const [saved, setSaved] = useState<Settings>();
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const {ask, dialog} = useConfirm();
  const [outcome, setOutcome] = useState<{ok: boolean; message: string}>();

  const load = async () => {
    const response = await fetch(`/api/config?server=${encodeURIComponent(server)}&id=${id}`);
    const reply = await response.json();
    if (!reply.ok) throw new Error(reply.message ?? reply.msg ?? 'Could not read the settings');
    setSaved(reply.data);
    setForm(Object.fromEntries(Object.entries(reply.data).map(([key, value]) => [key, String(value)])));
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setOutcome(undefined);
    await work().catch(e => setOutcome({ok: false, message: (e as Error).message}));
    setBusy(false);
  };

  useEffect(() => void run(load), []);

  const fields = saved?.cluster ? [...FIELDS, {key: 'instances' as const, label: 'Instances'}] : FIELDS;
  const save = (event: FormEvent) => {
    event.preventDefault();
    const changed = fields.filter(f => form[f.key].trim() !== String(saved![f.key]));
    if (!changed.length) return setOutcome({ok: true, message: 'Nothing changed'});
    const restarts = changed.some(f => f.key !== 'instances');
    const apply = () => run(async () => {
      // An empty number becomes NaN, sent as null, which the helper refuses.
      const settings = Object.fromEntries(changed.map(f => [f.key, f.key === 'cron' ? form.cron.trim() : parseFloat(form[f.key])]));
      const reply = await send('POST', '/api/config', {server, id, settings});
      if (!reply.ok) throw new Error(reply.message ?? 'PM2 refused');
      setOutcome({ok: true, message: 'Saved'});
      await load();
    });
    if (!restarts) return apply();
    ask({title: `Restart ${name} to apply this?`, description: `PM2 restarts every instance (${saved!.instances} running).`, actionLabel: 'Save and restart', isDestructive: false, onConfirm: apply});
  };

  if (!saved) {
    return (
      <VStack gap={2}>
        {outcome ? <Banner status="error" title={outcome.message} /> : <Skeleton height={160} />}
        {outcome && <HStack><Button label="Try again" variant="secondary" isDisabled={busy} onClick={() => run(load)} /></HStack>}
      </VStack>
    );
  }
  return (
    <form onSubmit={save}>
      <VStack gap={3}>
        <Heading level={2}>PM2 settings</Heading>
        <Grid columns={{minWidth: 240}} gap={3}>
          {fields.map(f => <TextInput key={f.key} label={f.label} value={form[f.key]} onChange={value => setForm({...form, [f.key]: value})} />)}
        </Grid>
        <Text color="secondary">
          Applies to every instance of {name}. An ecosystem file overrides this at the next deploy. Run pm2 save on the server to keep it after a reboot.
        </Text>
        <HStack gap={2}>
          <Button label="Save settings" type="submit" variant="primary" isDisabled={busy} isLoading={busy} />
        </HStack>
        {outcome && <Banner status={outcome.ok ? 'success' : 'error'} title={outcome.message} />}
        {dialog}
      </VStack>
    </form>
  );
}
