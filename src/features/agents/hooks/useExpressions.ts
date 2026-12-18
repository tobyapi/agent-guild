// 表情の差分を読むフック。使うエージェントの分だけ取得する（expressionsStore）。
import { useEffect } from 'react';
import type { AgentExpressions, ExpressionSlot } from '@/shared/types/domain';
import { ensureExpressions, useExpressionsStore } from '../expressionsStore';

const NONE: AgentExpressions = {};

/** そのエージェントの表情（スロット → data URL）。まだ読めていない・人間（null）なら空 */
export function useAgentExpressions(agentId: string | null): AgentExpressions {
  useEffect(() => {
    if (agentId !== null) ensureExpressions(agentId);
  }, [agentId]);
  return useExpressionsStore((state) => (agentId === null ? NONE : (state.byAgent[agentId] ?? NONE)));
}

/** その表情の絵（slot が null・絵がないなら undefined = 通常の顔を使う） */
export function useAgentExpression(agentId: string | null, slot: ExpressionSlot | null): string | undefined {
  const wanted = slot === null ? null : agentId;
  useEffect(() => {
    if (wanted !== null) ensureExpressions(wanted);
  }, [wanted]);
  return useExpressionsStore((state) => (wanted === null || slot === null ? undefined : state.byAgent[wanted]?.[slot]));
}
