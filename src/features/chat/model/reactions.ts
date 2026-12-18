// 発言の足元のリアクション（docs/design.md「リアクションと感情の表現」）の、画面に依らない決まりごと。
import { REACTION_CHOICES } from '@/shared/lib/reactions';
import { HUMAN_ID } from '@/shared/types/domain';
import type { Reaction } from '@/shared/types/domain';

/** 発言にポインタを載せたときに 1 クリックで選べる候補（一覧の先頭から） */
export const QUICK_REACTIONS: readonly string[] = REACTION_CHOICES.slice(0, 4);

/** 一覧（ポップオーバー）の列の数。上下の矢印キーはこの数だけ動く */
export const PICKER_COLUMNS = 7;

/** 添えた一言のうち、絵文字の隣に見せる長さ（エージェントが書けるのは 24 文字まで。Rust の NOTE_LIMIT） */
const NOTE_VISIBLE_LENGTH = 24;

/** 自分（人間）がその発言に付けている絵文字。なければ null（同じ人は 1 つの発言に 1 つまで） */
export function ownReaction(reactions: readonly Reaction[] | undefined): string | null {
  return reactions?.find((reaction) => reaction.actorId === HUMAN_ID)?.emoji ?? null;
}

/** 絵文字を選んだときに送る値: 付けているものをもう一度選べば外す（null）、違えば付け替える */
export function pickedReaction(current: string | null, picked: string): string | null {
  return current === picked ? null : picked;
}

/** 絵文字の隣に見せる一言。長いものは切り詰める（全文はツールチップと読み上げで伝える）。なければ null */
export function visibleNote(note: string | null): string | null {
  const characters = Array.from(note?.trim() ?? '');
  if (characters.length === 0) return null;
  if (characters.length <= NOTE_VISIBLE_LENGTH) return characters.join('');
  return `${characters.slice(0, NOTE_VISIBLE_LENGTH - 1).join('')}…`;
}

/**
 * 一覧の中の矢印キーの移動先（升目。左右は 1 つずつで端で止まる、上下は 1 段ずつ。Home / End は先頭・末尾）。
 * 動かないキー・動けない向きなら null
 */
export function pickerMove(key: string, current: number, count: number): number | null {
  const targets: Record<string, number> = {
    ArrowRight: current + 1,
    ArrowLeft: current - 1,
    ArrowDown: current + PICKER_COLUMNS,
    ArrowUp: current - PICKER_COLUMNS,
    Home: 0,
    End: count - 1,
  };
  const target = targets[key];
  if (target === undefined || target === current) return null;
  // 最後の段が短いとき、下へは末尾まで（上の段の右端から降りられるように）
  if (key === 'ArrowDown' && target >= count) {
    return Math.floor(current / PICKER_COLUMNS) < Math.floor((count - 1) / PICKER_COLUMNS) ? count - 1 : null;
  }
  return target >= 0 && target < count ? target : null;
}
