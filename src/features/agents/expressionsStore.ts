// 表情の差分（エージェントごと）。使うエージェントの分だけ取得し、expressions-changed で取り直す。
import { create } from 'zustand';
import { reportError } from '@/shared/ui';
import type { AgentExpressions, ExpressionSlot } from '@/shared/types/domain';
import { agentsApi } from './api';

interface ExpressionsStoreState {
  /** agentId → 表情（スロット → data URL）。まだ取得していないエージェントはキーがない */
  byAgent: Record<string, AgentExpressions>;
}

export const useExpressionsStore = create<ExpressionsStoreState>()(() => ({ byAgent: {} }));

const loading = new Set<string>();

function put(agentId: string, expressions: AgentExpressions): AgentExpressions {
  useExpressionsStore.setState((state) => ({ byAgent: { ...state.byAgent, [agentId]: expressions } }));
  return expressions;
}

async function load(agentId: string): Promise<void> {
  if (loading.has(agentId)) return;
  loading.add(agentId);
  try {
    put(agentId, await agentsApi.expressions(agentId));
  } finally {
    loading.delete(agentId);
  }
}

/** まだ読んでいなければ読む（顔を出す場所から呼ぶ。失敗しても通常の顔で表示できる） */
export function ensureExpressions(agentId: string): void {
  if (!(agentId in useExpressionsStore.getState().byAgent)) load(agentId).catch(reportError);
}

/** expressions-changed: 取得済みのエージェントだけ取り直す */
export function reloadExpressionsIfLoaded(agentId: string): void {
  if (agentId in useExpressionsStore.getState().byAgent) load(agentId).catch(reportError);
}

/** 表情を1つ差し替える（image が null なら消す） */
export async function setExpression(agentId: string, slot: ExpressionSlot, image: string | null): Promise<void> {
  put(agentId, await agentsApi.setExpression(agentId, slot, image));
}

/** 画像を描けるバックエンドに表情の差分を描いてもらい、まとめて入れ替える */
export async function generateExpressions(agentId: string, backendId: string): Promise<AgentExpressions> {
  return put(agentId, await agentsApi.generateExpressions(agentId, backendId));
}

export async function cancelExpressionGeneration(): Promise<void> {
  await agentsApi.cancelExpressionGeneration();
}
