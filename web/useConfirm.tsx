import {useImperativeAlertDialog} from '@astryxdesign/core/AlertDialog';

type Question = {title: string; description: string; actionLabel: string; isDestructive?: boolean; onConfirm: () => unknown};

/** Render `dialog` once, call `ask` before anything that interrupts or removes something. */
export function useConfirm() {
  const dialog = useImperativeAlertDialog();
  const ask = ({title, description, actionLabel, isDestructive = true, onConfirm}: Question) =>
    dialog.show({
      title,
      description,
      actionLabel,
      actionVariant: isDestructive ? 'destructive' : 'primary',
      onAction: () => {
        dialog.hide();
        onConfirm();
      },
    });
  return {ask, dialog: dialog.element};
}
