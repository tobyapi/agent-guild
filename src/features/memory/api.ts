import { invoke } from '@/shared/api';
import type { MemoryCardInput, MemoryCardPatch } from '@/shared/types/domain';

export const memoryApi = {
  /** エージェント1人の記憶（刻印・エピソード・氷室）と、プロンプトに入る量の目安 */
  ledger: (agentId: string) => invoke('get_memory_ledger', { agentId }),
  /** チャンネルの黒板（ID の昇順） */
  board: (channelId: string) => invoke('list_board', { channelId }),
  add: (input: MemoryCardInput) => invoke('add_memory', { input }),
  /** 指定した項目だけを変える（null の項目はそのまま） */
  update: (id: number, patch: MemoryCardPatch) => invoke('update_memory', { id, patch }),
  remove: (id: number) => invoke('delete_memory', { id }),
  /** topic を含む記憶をまとめて忘れ、消した件数を返す */
  forgetTopic: (agentId: string, topic: string) => invoke('forget_memory_topic', { agentId, topic }),
};
