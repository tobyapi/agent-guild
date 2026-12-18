import { useMemo } from 'react';
import { Button, ConfirmDialog, EmptyState, Icon, notifyInfo } from '@/shared/ui';
import type { MemoryLedger } from '@/shared/types/domain';
import { focusKey } from '../hooks/useFocusReturn';
import { useLedgerActions } from '../hooks/useLedgerActions';
import { t } from '../i18n';
import { ledgerSections } from '../model/ledger';
import type { LedgerChannel } from '../model/ledger';
import { emptyDraft } from '../model/validation';
import type { CardDraft } from '../model/validation';
import { addMemory, retryMemoryLedger } from '../store';
import type { LedgerTarget } from '../store';
import { CardForm } from './CardForm';
import { ForgetTopic } from './ForgetTopic';
import { LedgerGauges } from './LedgerGauges';
import { LedgerLists } from './LedgerLists';
import styles from './Ledger.module.css';

export interface LedgerViewProps {
  target: LedgerTarget;
  ledger: MemoryLedger;
  /** 取り直しに失敗して、少し前の内容を見せている */
  stale: boolean;
  channels: ReadonlyArray<LedgerChannel>;
}

/** 手帳の中身: 量の目安・記憶を足す・刻印／エピソード／氷室の一覧・話題ごとに忘れる */
export function LedgerView({ target, ledger, stale, channels }: LedgerViewProps) {
  const sections = useMemo(() => ledgerSections(ledger.cards), [ledger.cards]);
  const actions = useLedgerActions(sections);
  const empty = ledger.cards.length === 0;

  const add = (draft: CardDraft) =>
    addMemory({
      agentId: target.agentId,
      channelId: draft.channelId,
      kind: draft.kind,
      class: draft.class,
      importance: draft.importance,
      body: draft.body,
    });

  const addArea =
    actions.panel?.type === 'add' ? (
      <CardForm
        mode="add"
        initial={emptyDraft()}
        channels={channels}
        coreLimit={ledger.coreLimit}
        save={add}
        onSaved={() => {
          notifyInfo(t('added'));
          actions.closePanel();
        }}
        onCancel={actions.closePanel}
      />
    ) : empty ? (
      <EmptyState title={t('emptyTitle')} action={<AddButton primary onClick={actions.openAdd} />}>
        {t('emptyBody', { name: target.name })}
      </EmptyState>
    ) : (
      <div className={styles.toolbar}>
        <AddButton onClick={actions.openAdd} />
      </div>
    );

  return (
    <div className={styles.view}>
      <LedgerGauges ledger={ledger} name={target.name} />
      {stale && (
        <div className={styles.stale} role="status">
          <span>{t('staleNotice')}</span>
          <Button size="sm" onClick={retryMemoryLedger}>
            {t('retry')}
          </Button>
        </div>
      )}
      {addArea}
      {!empty && <LedgerLists sections={sections} actions={actions} channels={channels} coreLimit={ledger.coreLimit} />}
      {!empty && <ForgetTopic target={target} cards={ledger.cards} />}
      {actions.deleting && (
        <ConfirmDialog
          title={t('deleteTitle')}
          message={
            <>
              <p className={styles.quote}>{actions.deleting.body}</p>
              <p>{t('deleteMessage', { name: target.name })}</p>
            </>
          }
          confirmLabel={t('deleteConfirm')}
          danger
          busy={actions.removing}
          onConfirm={actions.confirmDelete}
          onCancel={actions.cancelDelete}
        />
      )}
    </div>
  );
}

/** 「記憶を足す」（空の手帳では主ボタン）。作業の場所を閉じたら、ここへフォーカスを戻す */
function AddButton({ primary, onClick }: { primary?: boolean; onClick: () => void }) {
  return (
    <Button
      variant={primary ? 'primary' : 'ghost'}
      size={primary ? 'md' : 'sm'}
      data-focus-key={focusKey.add}
      onClick={onClick}
    >
      <Icon name="plus" />
      {t('addMemory')}
    </Button>
  );
}
