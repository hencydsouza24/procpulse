import {useState, type FormEvent, type ReactNode} from 'react';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Layout, LayoutContent, LayoutFooter} from '@astryxdesign/core/Layout';
import {VStack, HStack} from '@astryxdesign/core/Stack';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';

/** A form in a dialog. onSubmit throws to keep it open and show why. */
export default function FormDialog({title, submitLabel, onSubmit, onClose, children}: {
  title: string; submitLabel: string; onSubmit: () => Promise<unknown>; onClose: () => void; children: ReactNode;
}) {
  const [failure, setFailure] = useState('');
  const [isBusy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setFailure('');
    try {
      await onSubmit();
      onClose();
    } catch (error) {
      setFailure((error as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog isOpen onOpenChange={onClose} purpose="form" width={560} maxHeight="90dvh">
      <form onSubmit={submit}>
        <Layout
          header={<DialogHeader title={title} onOpenChange={onClose} />}
          content={
            <LayoutContent>
              <VStack gap={4}>
                {children}
                {failure && <Banner status="error" title={failure} />}
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} hAlign="end">
                <Button label="Cancel" variant="secondary" onClick={onClose} />
                <Button label={submitLabel} type="submit" variant="primary" isLoading={isBusy} />
              </HStack>
            </LayoutFooter>
          }
        />
      </form>
    </Dialog>
  );
}
