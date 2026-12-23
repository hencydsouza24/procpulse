import {HStack} from '@astryxdesign/core/Stack';
import {Button} from '@astryxdesign/core/Button';
import {DropdownMenu} from '@astryxdesign/core/DropdownMenu';

type Props = {isPaused: boolean; canTest: boolean; onEdit: () => void; onPause: () => void; onTest: () => void; onDelete: () => void};

/** The same four things for an alert rule and an uptime check. */
export default function RowMenu({isPaused, canTest, onEdit, onPause, onTest, onDelete}: Props) {
  return (
    <HStack gap={2} hAlign="end">
      <Button label="Edit" size="sm" variant="secondary" onClick={onEdit} />
      <DropdownMenu
        button={{label: 'More', size: 'sm', variant: 'secondary'}}
        items={[
          {label: 'Send a test message', isDisabled: !canTest, onClick: onTest},
          {label: isPaused ? 'Resume' : 'Pause', onClick: onPause},
          {type: 'divider'},
          {label: 'Delete', variant: 'destructive', onClick: onDelete},
        ]}
      />
    </HStack>
  );
}
