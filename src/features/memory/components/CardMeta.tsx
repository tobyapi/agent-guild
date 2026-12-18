import { formatDateTime, isoTime } from '@/shared/lib/time';
import { Badge, Icon } from '@/shared/ui';
import type { MemoryCard } from '@/shared/types/domain';
import { focusKey } from '../hooks/useFocusReturn';
import { t } from '../i18n';
import { scopeOf } from '../model/ledger';
import type { LedgerChannel } from '../model/ledger';
import styles from './CardRow.module.css';

export interface CardMetaProps {
  card: MemoryCard;
  channels: ReadonlyArray<LedgerChannel>;
  disabled: boolean;
  describedBy: string;
  /** 範囲を変える（null は全体） */
  onMove: (channelId: string | null) => void;
}

/** 行の札と記録: 忘れる速さ・重要度・範囲（その場で変えられる）・想起・作った時刻（氷室なら沈んだ時刻も） */
export function CardMeta({ card, channels, disabled, describedBy, onMove }: CardMetaProps) {
  return (
    <div className={styles.meta}>
      <Badge tone="outline" title={t(`classHint_${card.class}`)}>
        {t(`class_${card.class}`)}
      </Badge>
      <span>{t('importance', { value: card.importance })}</span>
      <ScopeSelect card={card} channels={channels} disabled={disabled} describedBy={describedBy} onMove={onMove} />
      <RecallInfo card={card} />
      <Stamp label={t('created')} at={card.createdAt} />
      {card.archivedAt !== null && <Stamp label={t('archivedAt')} at={card.archivedAt} />}
    </div>
  );
}

/** 範囲の選択（全体・チャンネル）。一覧にないチャンネルは「削除されたチャンネル」として選べない形で残す */
function ScopeSelect({ card, channels, disabled, describedBy, onMove }: CardMetaProps) {
  const deleted = scopeOf(card, channels).type === 'deleted';
  return (
    <span className={styles.scope}>
      <select
        className={styles.scopeSelect}
        aria-label={t('scopeLabel')}
        aria-describedby={describedBy}
        data-focus-key={focusKey.scope(card.id)}
        value={card.channelId ?? ''}
        disabled={disabled}
        onChange={(event) => onMove(event.target.value === '' ? null : event.target.value)}
      >
        <option value="">{t('scopeGlobal')}</option>
        {deleted && card.channelId !== null && (
          <option value={card.channelId} disabled>
            {t('scopeDeleted')}
          </option>
        )}
        {channels.map((channel) => (
          <option key={channel.id} value={channel.id}>
            {t('scopeChannel', { name: channel.name })}
          </option>
        ))}
      </select>
      <Icon name="chevron" className={styles.chevron} />
    </span>
  );
}

/**
 * 想起の回数と最後の時刻。刻印は想起を待たずに毎回渡すので、思い出したことがなくても「まだ」とは書かない
 * （エピソードだったころの回数だけを見せる）
 */
function RecallInfo({ card }: { card: MemoryCard }) {
  if (card.recallCount === 0) return card.kind === 'core' ? null : <span>{t('neverRecalled')}</span>;
  return (
    <>
      <span>{t('recallCount', { count: card.recallCount })}</span>
      {card.lastRecalledAt !== null && <Stamp label={t('lastRecalled')} at={card.lastRecalledAt} />}
    </>
  );
}

/** 「作成 2026/12/01 9:05」のような、名前つきの時刻 */
function Stamp({ label, at }: { label: string; at: number }) {
  return (
    <span className={styles.stamp}>
      {label}
      <time dateTime={isoTime(at)}>{formatDateTime(at)}</time>
    </span>
  );
}
