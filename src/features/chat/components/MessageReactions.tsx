import { useCallback, useId, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { Reaction } from '@/shared/types/domain';
import { Icon } from '@/shared/ui';
import type { AuthorView } from '../model/authors';
import { ownReaction, pickedReaction, QUICK_REACTIONS } from '../model/reactions';
import { reactToMessage } from '../reactions';
import { t } from '../i18n';
import { ReactionChips } from './ReactionChips';
import { ReactionPicker } from './ReactionPicker';
import styles from './MessageReactions.module.css';

export interface MessageReactionsProps {
  messageId: string;
  /** 発言に付いているリアクション（なければ undefined） */
  reactions: readonly Reaction[] | undefined;
  /** リアクションを付けた人の表示（発言者と同じ引き方） */
  resolveAuthor: (authorId: string) => AuthorView;
}

/**
 * 発言の足元のリアクション札と、リアクションを付ける操作。発言（article）の最後に、子として直接置くこと
 * （札は本文の列に入り、バーは発言の右上に浮く。バーの出し入れは親へのポインタとフォーカスで決まる）。
 * 絵文字を選ぶと付く。違う絵文字なら付け替わり、付けているものをもう一度選ぶ（か自分の札を押す）と外れる
 */
export function MessageReactions({ messageId, reactions, resolveAuthor }: MessageReactionsProps) {
  const own = ownReaction(reactions);
  const pick = (emoji: string) => void reactToMessage(messageId, pickedReaction(own, emoji));
  return (
    <>
      {reactions !== undefined && reactions.length > 0 && (
        <ReactionChips
          reactions={reactions}
          resolveAuthor={resolveAuthor}
          onRemoveOwn={() => void reactToMessage(messageId, null)}
        />
      )}
      <ReactionBar own={own} onPick={pick} />
    </>
  );
}

/** バーの中の ←→ / Home / End: ボタンの間でフォーカスを動かす（端で折り返す）。一覧の中のキーには触れない */
function moveInToolbar(event: KeyboardEvent<HTMLDivElement>): void {
  const buttons = Array.from(event.currentTarget.children).filter(
    (child): child is HTMLButtonElement => child instanceof HTMLButtonElement,
  );
  const current = buttons.indexOf(event.target as HTMLButtonElement);
  const targets: Record<string, number> = {
    ArrowRight: current + 1,
    ArrowLeft: current - 1,
    Home: 0,
    End: buttons.length - 1,
  };
  const target = targets[event.key];
  if (current < 0 || target === undefined) return;
  event.preventDefault();
  buttons[(target + buttons.length) % buttons.length]?.focus();
}

interface ReactionBarProps {
  own: string | null;
  onPick: (emoji: string) => void;
}

/**
 * リアクションを付けるバー（toolbar）: よく使う絵文字と、すべての候補を開く「リアクション」ボタン。
 * Tab で届くのは「リアクション」ボタン 1 つ。そこから ←→ で絵文字へ動ける。ホバーしなくてもキーボードで使える
 */
function ReactionBar({ own, onPick }: ReactionBarProps) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);
  const pickFromMenu = (emoji: string) => {
    close(true);
    onPick(emoji);
  };
  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    setOpen(true);
  };
  const label = t('reactionButton');
  return (
    <div
      className={styles.bar}
      role="toolbar"
      aria-label={t('reactionBar')}
      data-open={open ? '' : undefined}
      onKeyDown={moveInToolbar}
    >
      {QUICK_REACTIONS.map((emoji) => {
        const quickLabel = t('reactionWith', { emoji });
        return (
          <button
            key={emoji}
            type="button"
            tabIndex={-1}
            className={styles.quick}
            aria-label={quickLabel}
            title={quickLabel}
            aria-pressed={own === emoji}
            onClick={() => onPick(emoji)}
          >
            {emoji}
          </button>
        );
      })}
      <button
        ref={triggerRef}
        type="button"
        className={styles.trigger}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={onTriggerKeyDown}
      >
        <Icon name="smile" />
      </button>
      {open && <ReactionPicker id={menuId} own={own} onPick={pickFromMenu} onClose={close} />}
    </div>
  );
}
