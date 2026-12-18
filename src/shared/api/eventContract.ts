// Rust → React のイベントの型表。docs/design.md §4 の表と常に一致させる。
import type { ActivityState, Delegation, MemoryChanged, Message, OperationApproval } from '@/shared/types/domain';

export interface SkillsChanged {
  agentId: string;
}

/** イベント名 → ペイロード（Rust → React） */
export interface EventMap {
  /** 新しい発言が保存されるたび（人間の発言も含めてすべて） */
  'message-created': Message;
  /** 保存済みの発言が変わった（リアクションが付いた・外れた）。全体の最新の値。React は id で置き換える */
  'message-updated': Message;
  /** 実行中の表示・待機数が変わるたび（全体の最新状態） */
  'activity-changed': ActivityState;
  /** エージェント・チャンネル・プロフィール・バックエンド・ランナー状態が変わった。get_snapshot を取り直す */
  'state-changed': null;
  /** そのエージェントのスキルが変わった */
  'skills-changed': SkillsChanged;
  /** ライブラリのフォルダ指定が変わった。get_skill_library を取り直す（フォルダの中身の変化は監視しない） */
  'skill-library-changed': null;
  /** 割り振りが作られた・サブタスクや全体の状態が変わった（全体の最新の値。React は id で置き換える） */
  'delegation-changed': Delegation;
  'operation-approval-changed': OperationApproval;
  /** 記憶が変わった（エージェントの返答・手帳からの編集・忘却の整理）。手帳や黒板を開いていれば取り直す */
  'memory-changed': MemoryChanged;
  /** そのエージェントの表情の差分が変わった。get_agent_expressions を取り直す */
  'expressions-changed': SkillsChanged;
}

export type EventName = keyof EventMap;
export type EventPayload<E extends EventName> = EventMap[E];

/** 先に購読しておくイベントの一覧（起動時に全部購読してから get_boot_status を呼ぶ） */
export const EVENT_NAMES = [
  'message-created',
  'message-updated',
  'activity-changed',
  'state-changed',
  'skills-changed',
  'skill-library-changed',
  'delegation-changed',
  'operation-approval-changed',
  'memory-changed',
  'expressions-changed',
] as const satisfies readonly EventName[];
