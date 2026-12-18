// 表情タブの並びと名前、まとめて描いてもらうバックエンドの選び方（バックエンドの ID では選ばず、申告で選ぶ）
import type { BackendInfo, ExpressionSlot } from '@/shared/types/domain';
import { tExpressions } from '../../../i18n/expressions';

/** 通常（アバターそのもの）のあとに並べる5つの表情 */
export const EXPRESSION_SLOTS = [
  'thinking',
  'joy',
  'focus',
  'confused',
  'eureka',
] as const satisfies readonly ExpressionSlot[];

const SLOT_KEYS = {
  thinking: 'slotThinking',
  joy: 'slotJoy',
  focus: 'slotFocus',
  confused: 'slotConfused',
  eureka: 'slotEureka',
} as const satisfies Record<ExpressionSlot, string>;

export function slotLabel(slot: ExpressionSlot): string {
  return tExpressions(SLOT_KEYS[slot]);
}

export interface Painters {
  /** いま頼める、画像を描けるバックエンド（最初の1つ）。なければ null */
  ready: BackendInfo | null;
  /** 画像を描けると申告しているバックエンド（準備中も含む） */
  capable: BackendInfo[];
}

export function painters(backends: readonly BackendInfo[]): Painters {
  const capable = backends.filter((backend) => backend.frameGeneration);
  return { ready: capable.find((backend) => backend.status === 'ready') ?? null, capable };
}
