// 手帳の並べ方と、記憶の範囲の読み方（表示のための計算）
import type { MemoryCard } from '@/shared/types/domain';

/** 範囲の表示と選択に使うチャンネル（この feature はチャンネルの一覧を読まず、呼び出し側から受け取る） */
export interface LedgerChannel {
  id: string;
  name: string;
}

export interface LedgerSections {
  /** 刻印: 重要度の高い順（同じなら新しい順） */
  core: MemoryCard[];
  /** エピソード: 新しい順 */
  episodes: MemoryCard[];
  /** 氷室: 沈んだのが新しい順 */
  archived: MemoryCard[];
}

const newestFirst = (a: MemoryCard, b: MemoryCard) => b.createdAt - a.createdAt || b.id - a.id;

/** 手帳の記憶を、刻印・エピソード・氷室に分けて並べる（黒板は手帳に含めない） */
export function ledgerSections(cards: readonly MemoryCard[]): LedgerSections {
  const active = cards.filter((card) => card.archivedAt === null);
  return {
    core: active
      .filter((card) => card.kind === 'core')
      .sort((a, b) => b.importance - a.importance || newestFirst(a, b)),
    episodes: active.filter((card) => card.kind === 'episode').sort(newestFirst),
    archived: cards
      .filter((card) => card.kind !== 'board' && card.archivedAt !== null)
      .sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0) || newestFirst(a, b)),
  };
}

/** 同じ区画で隣にある記憶（消したあとのフォーカスの置き場。次の行、なければ前の行） */
export function neighbourOf(sections: LedgerSections, id: number): MemoryCard | null {
  for (const list of [sections.core, sections.episodes, sections.archived]) {
    const index = list.findIndex((card) => card.id === id);
    if (index >= 0) return list[index + 1] ?? list[index - 1] ?? null;
  }
  return null;
}

/** 記憶の範囲: 全体・チャンネル限定・チャンネルが見つからない（削除された） */
export type CardScope = { type: 'global' } | { type: 'channel'; name: string } | { type: 'deleted' };

export function scopeOf(card: Pick<MemoryCard, 'channelId'>, channels: readonly LedgerChannel[]): CardScope {
  if (card.channelId === null) return { type: 'global' };
  const channel = channels.find((item) => item.id === card.channelId);
  return channel ? { type: 'channel', name: channel.name } : { type: 'deleted' };
}
