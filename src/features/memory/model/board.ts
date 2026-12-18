// チャンネルの黒板の表示のための計算（書いた人の読み方と、消したあとのフォーカスの置き場）
import type { Agent, MemoryCard } from '@/shared/types/domain';

/** 黒板の行を書いたエージェントを引くための一覧（この feature はエージェントの一覧を読まず、呼び出し側から受け取る） */
export type BoardAuthor = Pick<Agent, 'id' | 'name' | 'deletedAt'>;

/** 行を書いた人: あなた（持ち主のない行）・エージェント・一覧に見つからないエージェント */
export type LineAuthor = { type: 'you' } | { type: 'agent'; name: string; deleted: boolean } | { type: 'unknown' };

export function lineAuthor(line: Pick<MemoryCard, 'agentId'>, agents: readonly BoardAuthor[]): LineAuthor {
  // 黒板に人間が書いたものは持ち主を持たない
  if (line.agentId === null) return { type: 'you' };
  const agent = agents.find((item) => item.id === line.agentId);
  return agent ? { type: 'agent', name: agent.name, deleted: agent.deletedAt !== null } : { type: 'unknown' };
}

/** 隣の行（消したあとのフォーカスの置き場。次の行、なければ前の行） */
export function lineNeighbour(lines: readonly MemoryCard[], id: number): MemoryCard | null {
  const index = lines.findIndex((line) => line.id === id);
  if (index < 0) return null;
  return lines[index + 1] ?? lines[index - 1] ?? null;
}
