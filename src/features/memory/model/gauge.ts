// プロンプトに入る量の目安（数え方は Rust と同じ。記憶1件の字数は MemoryCard.chars）
import type { MemoryCard } from '@/shared/types/domain';
import { NEAR_RATIO } from './limits';

export type GaugeLevel = 'ok' | 'near' | 'over';

export interface GaugeReading {
  used: number;
  limit: number;
  /** 帯の長さ（0〜1。上限を超えても 1） */
  ratio: number;
  level: GaugeLevel;
}

function levelOf(used: number, limit: number): GaugeLevel {
  if (used > limit) return 'over';
  return used >= limit * NEAR_RATIO ? 'near' : 'ok';
}

/** 使用量と上限から、帯の長さと知らせの段階を決める */
export function readGauge(used: number, limit: number): GaugeReading {
  if (limit <= 0) return { used, limit, ratio: used > 0 ? 1 : 0, level: used > 0 ? 'over' : 'ok' };
  const ratio = Math.min(Math.max(used / limit, 0), 1);
  return { used, limit, ratio, level: levelOf(used, limit) };
}

const total = (cards: readonly MemoryCard[]) => cards.reduce((sum, card) => sum + card.chars, 0);

/**
 * 刻印の使用量: 全体用の合計 + いちばん多いチャンネルの合計（Rust の ensure_budget と同じ）。
 * 1回の会話に入るのは「全体用 + そのチャンネル用」なので、チャンネルをまたいだ単純な合計にはしない
 */
export function coreUsage(cards: readonly MemoryCard[]): number {
  const perChannel = new Map<string, number>();
  let global = 0;
  for (const card of cards) {
    if (card.kind !== 'core' || card.archivedAt !== null) continue;
    if (card.channelId === null) global += card.chars;
    else perChannel.set(card.channelId, (perChannel.get(card.channelId) ?? 0) + card.chars);
  }
  return global + Math.max(0, ...perChannel.values());
}

/** 現役のエピソードの合計（1回の想起で渡すのは、このうち話題に関係する分だけ） */
export function episodeUsage(cards: readonly MemoryCard[]): number {
  return total(cards.filter((card) => card.kind === 'episode' && card.archivedAt === null));
}

/** 黒板の合計 */
export function boardUsage(cards: readonly MemoryCard[]): number {
  return total(cards);
}
