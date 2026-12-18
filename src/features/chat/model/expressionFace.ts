// 表情の選び方（docs/design.md「表情の差分」）: 届いた発言の :emote の気分と、実行中の状態から顔を決める。
// 気分・動作と表情の対応表の正は @/shared/lib/emote。ここは「どの発言・だれに当てはめるか」と「絵がないときの印」を決める。
import { isImageAvatar } from '@/shared/lib/avatar';
import { activityPhase, EXPRESSION_BADGE, firstEmoteMood, MOOD_EXPRESSION, PHASE_EXPRESSION } from '@/shared/lib/emote';
import type { ExpressionSlot, Expressiveness, Message } from '@/shared/types/domain';
import type { AuthorView } from './authors';

/**
 * 発言のまとまりの先頭のアバターに出す表情。本文の最初の（気分の分かる）:emote から決める。
 * 気分がない・ささやき・人間・削除済み（不明）のエージェント・エラー発言は null（通常の顔のまま）
 */
export function messageExpression(
  message: Pick<Message, 'content' | 'kind'>,
  author: Pick<AuthorView, 'human' | 'deleted'>,
): ExpressionSlot | null {
  if (author.human || author.deleted || message.kind === 'error') return null;
  const mood = firstEmoteMood(message.content);
  return mood === null ? null : MOOD_EXPRESSION[mood];
}

/** 動作中の表情（考えているあいだは思案、道具で作業しているあいだは集中） */
export function activityExpression(detail: string): ExpressionSlot {
  return PHASE_EXPRESSION[activityPhase(detail)];
}

export interface Face {
  /** アバターに出す絵（表情の絵。なければ通常のアバター） */
  avatar: string;
  /** 通常の顔に重ねる印（絵文字）。表情の絵があるとき・表情なし・静寂では null */
  badge: string | null;
}

/**
 * 表情の絵があればそれを、なければ通常の顔に小さな印を重ねる（アバターとして表示できない絵も「ない」と同じに扱う）。
 * 表情なし（slot が null）と全体設定「静寂」では、通常の顔のまま何も足さない
 */
export function expressionFace(
  avatar: string,
  slot: ExpressionSlot | null,
  image: string | undefined,
  level: Expressiveness,
): Face {
  if (slot === null || level === 'quiet') return { avatar, badge: null };
  return image && isImageAvatar(image) ? { avatar: image, badge: null } : { avatar, badge: EXPRESSION_BADGE[slot] };
}
