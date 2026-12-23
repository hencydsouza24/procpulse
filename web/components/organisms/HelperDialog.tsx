import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Layout, LayoutContent, LayoutFooter} from '@astryxdesign/core/Layout';
import {HStack} from '@astryxdesign/core/Stack';
import {Button} from '@astryxdesign/core/Button';
import {HelperStep} from '@/components/molecules/SetupSteps.tsx';
import {useServers} from '@/api/queries.ts';

export default function HelperDialog({server, isUpdate, onClose}: {server: string; isUpdate?: boolean; onClose: () => void}) {
  const {data} = useServers();
  const found = data?.find(s => s.name === server);
  const isDone = Boolean(found?.hasHelper && !found.helperOutdated);
  return (
    <Dialog isOpen onOpenChange={onClose} width={680} maxHeight="90dvh">
      <Layout
        header={<DialogHeader title={`${isUpdate ? 'Update' : 'Set up'} the helper on ${server}`} onOpenChange={onClose} />}
        content={<LayoutContent><HelperStep title="Run this on the server" isDone={isDone} isUpdate={isUpdate} /></LayoutContent>}
        footer={<LayoutFooter><HStack hAlign="end"><Button label={isDone ? 'Done' : 'Close'} variant={isDone ? 'primary' : 'secondary'} onClick={onClose} /></HStack></LayoutFooter>}
      />
    </Dialog>
  );
}
