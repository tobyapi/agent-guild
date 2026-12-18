import { HUMAN_ID } from '@/shared/types/domain';
import type { Reaction } from '@/shared/types/domain';
import { Avatar, VisuallyHidden } from '@/shared/ui';
import type { AuthorView } from '../model/authors';
import { visibleNote } from '../model/reactions';
import { t } from '../i18n';
import styles from './MessageReactions.module.css';

export interface ReactionChipsProps {
  reactions: readonly Reaction[];
  /** リアクションを付けた人の表示（発言者と同じ引き方。削除済み・不明も名前で出す） */
  resolveAuthor: (authorId: string) => AuthorView;
  /** 自分の札を押したとき（外す） */
  onRemoveOwn: () => void;
}

/** 発言の足元のリアクション札。1 件に 1 枚（同じ人は 1 つの発言に 1 つ）で、付いた順に並べる */
export function ReactionChips({ reactions, resolveAuthor, onRemoveOwn }: ReactionChipsProps) {
  return (
    <ul className={styles.chips} role="list" aria-label={t('reactionList')}>
      {reactions.map((reaction) => (
        <li key={reaction.actorId} className={styles.item}>
          <ReactionChip reaction={reaction} actor={resolveAuthor(reaction.actorId)} onRemoveOwn={onRemoveOwn} />
        </li>
      ))}
    </ul>
  );
}

interface ReactionChipProps {
  reaction: Reaction;
  actor: AuthorView;
  onRemoveOwn: () => void;
}

/**
 * だれが・何を・添えた一言。名前と一言の全文はツールチップと読み上げで伝える（アバターと絵文字は装飾）。
 * 削除済みは名前に（削除済み）を添える。不明なメンバーは名前がすでに括弧書きなので重ねない
 */
function chipLabel(reaction: Reaction, actor: AuthorView): string {
  const marked = actor.deleted && actor.name !== t('unknownMember');
  const name = marked ? `${actor.name}${t('deletedNote')}` : actor.name;
  const note = reaction.note?.trim() ?? '';
  if (note === '') return t('reactionBy', { name, emoji: reaction.emoji });
  return t('reactionByNote', { name, emoji: reaction.emoji, note });
}

/**
 * 札 1 枚: 小さなアバター（枠は付けない。メンション候補と同じ）・絵文字・エージェントが添えた一言
 * （短ければそのまま、長ければ切り詰める）。自分の札は押すと外せるボタンにする
 */
function ReactionChip({ reaction, actor, onRemoveOwn }: ReactionChipProps) {
  const note = visibleNote(reaction.note);
  const content = (
    <>
      <Avatar
        avatar={actor.avatar}
        name={actor.name}
        color={actor.color}
        size="xs"
        human={actor.human}
        deleted={actor.deleted}
      />
      <span className={styles.emoji} aria-hidden="true">
        {reaction.emoji}
      </span>
      {note !== null && (
        <span className={styles.note} aria-hidden="true">
          {note}
        </span>
      )}
    </>
  );
  if (reaction.actorId === HUMAN_ID) {
    const remove = t('reactionRemove', { emoji: reaction.emoji });
    return (
      <button
        type="button"
        className={styles.chip}
        data-own=""
        aria-label={remove}
        title={remove}
        onClick={onRemoveOwn}
      >
        {content}
      </button>
    );
  }
  const label = chipLabel(reaction, actor);
  return (
    <span className={styles.chip} title={label}>
      {content}
      <VisuallyHidden>{label}</VisuallyHidden>
    </span>
  );
}
