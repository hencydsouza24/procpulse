import {useState} from 'react';
import {parseAsString, useQueryState} from 'nuqs';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Heading} from '@astryxdesign/core/Text';
import {Banner} from '@astryxdesign/core/Banner';
import {Link} from '@astryxdesign/core/Link';
import {Button} from '@astryxdesign/core/Button';
import RowMenu from '@/components/molecules/RowMenu.tsx';
import CheckForm from '@/components/organisms/CheckForm.tsx';
import CheckHistoryDialog from '@/components/organisms/CheckHistoryDialog.tsx';
import ChecksTable from '@/components/organisms/ChecksTable.tsx';
import RuleForm from '@/components/organisms/RuleForm.tsx';
import RulesTable from '@/components/organisms/RulesTable.tsx';
import Page from '@/components/templates/Page.tsx';
import {errorOf} from '@/api/client.ts';
import {useChecks, useIsAdmin, useRules} from '@/api/queries.ts';
import {useDeleteCheck, useDeleteRule, usePauseCheck, usePauseRule, useTestCheck, useTestRule} from '@/api/mutations.ts';
import type {Check, Result, Rule} from '@/api/types.ts';
import {useConfirm} from '@/stores/confirm.ts';

export default function Alerts() {
  const isAdmin = useIsAdmin();
  const rules = useRules();
  const checks = useChecks();
  const [deleteRule, pauseRule, testRule] = [useDeleteRule(), usePauseRule(), useTestRule()];
  const [deleteCheck, pauseCheck, testCheck] = [useDeleteCheck(), usePauseCheck(), useTestCheck()];
  const ask = useConfirm(s => s.ask);
  const [tested, setTested] = useState<{name: string; result: Result}>();
  // Which dialog is open: rule-new, rule-3, check-new, check-3 or history-3.
  const [open, setOpen] = useQueryState('open', parseAsString);
  const [kind, id] = open?.split('-') ?? [];
  const close = () => void setOpen(null);
  const rule = rules.data?.find(r => String(r.id) === id);
  const check = checks.data?.find(c => String(c.id) === id);

  const actions = (type: 'rule' | 'check', item: Rule | Check) => {
    const [remove, pause, test] = type === 'rule' ? [deleteRule, pauseRule, testRule] : [deleteCheck, pauseCheck, testCheck];
    return (
      <RowMenu
        isPaused={item.paused}
        canTest={item.hasWebhook || item.hasPagerduty || Boolean(item.email)}
        onEdit={() => void setOpen(`${type}-${item.id}`)}
        onPause={() => pause.mutate({id: item.id, paused: !item.paused})}
        onTest={() => test.mutate({id: item.id}, {onSuccess: result => setTested({name: item.name, result})})}
        onDelete={() => ask({title: `Delete "${item.name}"?`, description: 'It stops watching and sends nothing more.', actionLabel: 'Delete', onConfirm: () => remove.mutate({id: item.id})})}
      />
    );
  };

  return (
    <Page title="Alerts and uptime" error={errorOf(deleteRule, pauseRule, testRule, deleteCheck, pauseCheck, testCheck, rules, checks)}>
      {tested && (
        <Banner key={`${tested.name} ${tested.result.ok}`} status={tested.result.ok ? 'success' : 'error'} isDismissable onDismiss={() => setTested(undefined)}
          title={tested.result.ok ? `Test message for "${tested.name}" was accepted.` : `Test message for "${tested.name}" failed. ${tested.result.message}`} />
      )}
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center">
          <Heading level={2}>Alert rules</Heading>
          {isAdmin && <Button label="Add rule" variant="primary" onClick={() => void setOpen('rule-new')} />}
        </HStack>
        <RulesTable rules={rules.data} renderActions={isAdmin ? item => actions('rule', item) : undefined} />
      </VStack>
      <VStack gap={3}>
        <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
          <Heading level={2}>Uptime checks</Heading>
          <HStack gap={4} vAlign="center">
            {checks.data?.some(c => c.isPublic) && <Link href="/status">Status page</Link>}
            {isAdmin && <Button label="Add check" variant="primary" onClick={() => void setOpen('check-new')} />}
          </HStack>
        </HStack>
        <ChecksTable checks={checks.data} onOpen={c => void setOpen(`history-${c.id}`)} renderActions={isAdmin ? item => actions('check', item) : undefined} />
      </VStack>
      {isAdmin && kind === 'rule' && (id === 'new' || rule) && <RuleForm existing={rule} onClose={close} />}
      {isAdmin && kind === 'check' && (id === 'new' || check) && <CheckForm existing={check} onClose={close} />}
      {kind === 'history' && check && <CheckHistoryDialog check={check} onClose={close} />}
    </Page>
  );
}
