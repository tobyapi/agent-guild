// 発言者スポットライト連動の「完了の余韻」で見せる表情の材料: エージェントごとの、いちばん新しい発言の気分。
// 発言（message-created）は、その動作の終わり（activity-changed）より先に届くので、余韻が始まる時点で読める。
import { firstEmoteMood, MOOD_EXPRESSION } from '@/shared/lib/emote';
import { HUMAN_ID, SYSTEM_ID } from '@/shared/types/domain';
import type { ExpressionSlot, Message, MessageKind } from '@/shared/types/domain';

interface Speech {
  channelId: string;
  expression: ExpressionSlot | null;
  /** 受け取った時刻（ミリ秒） */
  at: number;
}

/** 動作の結びになる発言（途中経過とシステムのお知らせは数えない） */
const SPOKEN_KINDS: ReadonlySet<MessageKind> = new Set<MessageKind>(['chat', 'autonomous', 'error']);

const speeches = new Map<string, Speech>();

/**
 * 発言に合う余韻の表情: 気持ちの装飾があればその気分の表情（ささやきは通常の顔 = null）、なければ喜び。
 * エラーは通常の顔のまま（発言のアバターと同じく、失敗を表情で飾らない）
 */
export function speechExpression(message: Pick<Message, 'kind' | 'content'>): ExpressionSlot | null {
  if (message.kind === 'error') return null;
  const mood = firstEmoteMood(message.content);
  return mood === null ? 'joy' : MOOD_EXPRESSION[mood];
}

/** message-created で届いたエージェントの発言を覚える（エージェントごとに、いちばん新しいものだけ） */
export function noteSpeech(message: Message, now: number = Date.now()): void {
  if (message.authorId === HUMAN_ID || message.authorId === SYSTEM_ID) return;
  if (!SPOKEN_KINDS.has(message.kind)) return;
  speeches.set(message.authorId, { channelId: message.channelId, expression: speechExpression(message), at: now });
}

/**
 * 余韻で見せる表情: since（動きはじめを見た時刻）からあとに、そのチャンネルで発言していれば、その発言の表情。
 * 発言せずに終えた（見送った・止められた）なら通常の顔（null）
 */
export function afterglowExpression(agentId: string, channelId: string, since: number): ExpressionSlot | null {
  const speech = speeches.get(agentId);
  return speech && speech.channelId === channelId && speech.at >= since ? speech.expression : null;
}

/** 覚えた発言を忘れる（テスト用） */
export function forgetSpeeches(): void {
  speeches.clear();
}
