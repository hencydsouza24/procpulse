import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Button} from '@astryxdesign/core/Button';
import {HelperStep} from './SetupSteps.tsx';
import {usePoll} from './usePoll.ts';
import type {Server} from './format.ts';

export default function HelperDialog({server, isUpdate, onSignedOut, onClose}: {server: string; isUpdate?: boolean; onSignedOut: () => void; onClose: () => void}) {
  const {data} = usePoll<Server[]>('/api/servers', onSignedOut);
  const found = data?.find(s => s.name === server);
  const isDone = Boolean(found?.hasHelper && !found.helperOutdated);
  return (
    <Dialog isOpen onOpenChange={onClose} width={680} maxHeight="90dvh" padding={4}>
      <VStack gap={4}>
        <DialogHeader title={`${isUpdate ? 'Update' : 'Set up'} the helper on ${server}`} onOpenChange={onClose} />
        <HelperStep title="Run this on the server" isDone={isDone} isUpdate={isUpdate} />
        <HStack hAlign="end"><Button label={isDone ? 'Done' : 'Close'} variant={isDone ? 'primary' : 'secondary'} onClick={onClose} /></HStack>
      </VStack>
    </Dialog>
  );
}
