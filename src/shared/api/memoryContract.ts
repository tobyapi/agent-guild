import type { MemoryCard, MemoryCardInput, MemoryCardPatch, MemoryLedger } from '@/shared/types/domain';

/** 記憶の手帳（エージェントの記憶とチャンネルの黒板を、人間が見て直す） */
export interface MemoryCommands {
  /** エージェント1人の記憶（刻印・エピソード・氷室）と、プロンプトに入る量の目安 */
  get_memory_ledger: { args: { agentId: string }; result: MemoryLedger };
  /** チャンネルの黒板（ID の昇順） */
  list_board: { args: { channelId: string }; result: MemoryCard[] };
  add_memory: { args: { input: MemoryCardInput }; result: MemoryCard };
  /** 指定した項目だけを変える（刻印への昇格・範囲の変更・氷室送りもここ） */
  update_memory: { args: { id: number; patch: MemoryCardPatch }; result: MemoryCard };
  delete_memory: { args: { id: number }; result: null };
  /** topic（2文字以上）を含む記憶をまとめて忘れ、消した件数を返す */
  forget_memory_topic: { args: { agentId: string; topic: string }; result: number };
}
