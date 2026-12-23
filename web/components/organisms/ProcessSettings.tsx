import {useState, type FormEvent} from 'react';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Grid} from '@astryxdesign/core/Grid';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import {Text, Heading} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {useSettings} from '@/api/queries.ts';
import {useSaveSettings} from '@/api/mutations.ts';
import type {Settings} from '@/api/types.ts';
import {useConfirm} from '@/stores/confirm.ts';

const FIELDS: {key: keyof Settings; label: string}[] = [
  {key: 'memoryMb', label: 'Memory limit, MB (0 = none)'},
  {key: 'maxRestarts', label: 'Max unstable restarts'},
  {key: 'restartDelay', label: 'Restart delay, ms'},
  {key: 'backoff', label: 'Crash backoff, ms (0 = off)'},
  {key: 'killTimeout', label: 'Kill timeout, ms'},
  {key: 'cron', label: 'Scheduled restart (cron)'},
];

export default function ProcessSettings({server, id, name}: {server: string; id: number; name: string}) {
  const {data: saved, error, isFetching, refetch} = useSettings(server, id);
  const send = useSaveSettings();
  const ask = useConfirm(s => s.ask);
  // Only what was typed; every other field shows the saved value.
  const [edits, setEdits] = useState<Partial<Record<keyof Settings, string>>>({});
  const [outcome, setOutcome] = useState<{ok: boolean; message: string}>();

  if (!saved) {
    if (!error) return <Skeleton height={160} />;
    return (
      <VStack gap={2}>
        <Banner status="error" title={error.message} />
        <HStack><Button label="Try again" variant="secondary" isDisabled={isFetching} onClick={() => void refetch()} /></HStack>
      </VStack>
    );
  }

  const fields = saved.cluster ? [...FIELDS, {key: 'instances' as const, label: 'Instances'}] : FIELDS;
  const valueOf = (key: keyof Settings) => edits[key] ?? String(saved[key]);
  const apply = async (changed: typeof fields) => {
    setOutcome(undefined);
    try {
      // An empty number becomes NaN, sent as null, which the helper refuses.
      const settings = Object.fromEntries(changed.map(({key}) => [key, key === 'cron' ? valueOf(key).trim() : parseFloat(valueOf(key))]));
      const reply = await send.mutateAsync({server, id, settings});
      if (!reply.ok) throw new Error(reply.message ?? 'PM2 refused');
      await refetch();
      setEdits({});
      setOutcome({ok: true, message: 'Saved'});
    } catch (e) {
      setOutcome({ok: false, message: (e as Error).message});
    }
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    const changed = fields.filter(({key}) => valueOf(key).trim() !== String(saved[key]));
    if (!changed.length) return setOutcome({ok: true, message: 'Nothing changed'});
    // Scaling only adds or removes instances; everything else restarts them.
    if (changed.every(f => f.key === 'instances')) return void apply(changed);
    ask({title: `Restart ${name} to apply this?`, description: `PM2 restarts every instance (${saved.instances} running).`, actionLabel: 'Save and restart', isDestructive: false, onConfirm: () => apply(changed)});
  };

  return (
    <form onSubmit={save}>
      <VStack gap={3}>
        <Heading level={2}>PM2 settings</Heading>
        <Grid columns={{minWidth: 240}} gap={3}>
          {fields.map(({key, label}) => <TextInput key={key} label={label} value={valueOf(key)} onChange={value => setEdits({...edits, [key]: value})} />)}
        </Grid>
        <Text color="secondary">
          Applies to every instance of {name}. An ecosystem file overrides this at the next deploy. Run pm2 save on the server to keep it after a reboot.
        </Text>
        <HStack gap={2}>
          <Button label="Save settings" type="submit" variant="primary" isDisabled={send.isPending} isLoading={send.isPending} />
        </HStack>
        {outcome && <Banner status={outcome.ok ? 'success' : 'error'} title={outcome.message} />}
      </VStack>
    </form>
  );
}
