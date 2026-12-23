import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {useConfirm} from '@/stores/confirm.ts';

export default function ConfirmDialog() {
  const {question, close} = useConfirm();
  if (!question) return null;
  return (
    <AlertDialog isOpen onOpenChange={close} title={question.title} description={question.description} actionLabel={question.actionLabel}
      actionVariant={question.isDestructive === false ? 'primary' : 'destructive'}
      onAction={() => {
        close();
        question.onConfirm();
      }} />
  );
}
