import { useId } from 'react';
import { cx } from '@/shared/lib/cx';
import { FieldError, Icon, IconButton, notifyInfo } from '@/shared/ui';
import type { MemoryCard } from '@/shared/types/domain';
import { focusKey } from '../hooks/useFocusReturn';
import type { LedgerActions } from '../hooks/useLedgerActions';
import { t } from '../i18n';
import type { LedgerChannel } from '../model/ledger';
import { draftOf } from '../model/validation';
import type { CardDraft } from '../model/validation';
import { updateMemory } from '../store';
import { CardForm } from './CardForm';
import { CardMeta } from './CardMeta';
import styles from './CardRow.module.css';

export interface MemoryCardRowProps {
  card: MemoryCard;
  actions: LedgerActions;
  channels: ReadonlyArray<LedgerChannel>;
  coreLimit: number;
}

/** 手帳の1件: 本文・札と記録・操作（直しているあいだは、その場で編集のフォームになる） */
export function MemoryCardRow({ card, actions, channels, coreLimit }: MemoryCardRowProps) {
  const bodyId = useId();
  if (actions.panel?.type === 'edit' && actions.panel.id === card.id) {
    // 種類（刻印）と範囲は行の操作で変えるので、編集で送るのは本文・重要度・忘れる速さだけ
    const save = (draft: CardDraft) =>
      updateMemory(card.id, { body: draft.body, importance: draft.importance, class: draft.class });
    return (
      <li className={styles.editing}>
        <CardForm
          mode="edit"
          initial={draftOf(card)}
          channels={channels}
          coreLimit={coreLimit}
          save={save}
          onSaved={() => {
            notifyInfo(t('saved'));
            actions.closePanel();
          }}
          onCancel={actions.closePanel}
        />
      </li>
    );
  }
  const busy = actions.busyId === card.id;
  const problem = actions.problem?.id === card.id ? actions.problem.message : null;
  return (
    <li className={styles.row} aria-busy={busy || undefined}>
      <p id={bodyId} className={styles.body}>
        {card.body}
      </p>
      <CardMeta
        card={card}
        channels={channels}
        disabled={busy}
        describedBy={bodyId}
        onMove={(channelId) => actions.moveScope(card, channelId)}
      />
      {problem && (
        <div role="alert" className={styles.problem}>
          <FieldError message={problem} />
        </div>
      )}
      <CardActions card={card} actions={actions} disabled={busy} describedBy={bodyId} />
    </li>
  );
}

interface CardActionsProps {
  card: MemoryCard;
  actions: LedgerActions;
  disabled: boolean;
  /** 操作の対象（本文）を読み上げで伝える */
  describedBy: string;
}

/** 行の操作: 刻印にする／外す・編集・氷室へ送る／戻す（エピソードと氷室だけ）・削除 */
function CardActions({ card, actions, disabled, describedBy }: CardActionsProps) {
  const pinned = card.kind === 'core';
  const archived = card.archivedAt !== null;
  return (
    <div className={styles.actions}>
      <IconButton
        label={pinned ? t('unpin') : t('pin')}
        className={cx(pinned && styles.pinned)}
        aria-describedby={describedBy}
        data-focus-key={focusKey.pin(card.id)}
        disabled={disabled}
        onClick={() => actions.togglePin(card)}
      >
        <Icon name="pin" />
      </IconButton>
      <IconButton
        label={t('edit')}
        aria-describedby={describedBy}
        data-focus-key={focusKey.edit(card.id)}
        disabled={disabled}
        onClick={() => actions.openEdit(card)}
      >
        <Icon name="edit" />
      </IconButton>
      {!pinned && (
        <IconButton
          label={archived ? t('restore') : t('archive')}
          aria-describedby={describedBy}
          data-focus-key={focusKey.shelve(card.id)}
          disabled={disabled}
          onClick={() => actions.toggleArchive(card)}
        >
          <Icon name={archived ? 'return' : 'archive'} />
        </IconButton>
      )}
      <IconButton
        label={t('delete')}
        aria-describedby={describedBy}
        data-focus-key={focusKey.remove(card.id)}
        disabled={disabled}
        onClick={() => actions.askDelete(card)}
      >
        <Icon name="trash" />
      </IconButton>
    </div>
  );
}
