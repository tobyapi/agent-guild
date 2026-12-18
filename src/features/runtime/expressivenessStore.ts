// 全体設定「表現の豊かさ」（静寂・標準・豊か）。エージェントへの指示（Rust）と、画面の動き・音の両方に効く。
import { create } from 'zustand';
import type { Expressiveness } from '@/shared/types/domain';
import { runtimeApi } from './api';

interface ExpressivenessState {
  level: Expressiveness;
}

export const useExpressivenessStore = create<ExpressivenessState>()(() => ({ level: 'standard' }));

/** いまの値を読む（起動時に1回） */
export async function loadExpressiveness(): Promise<void> {
  useExpressivenessStore.setState({ level: await runtimeApi.expressiveness() });
}

/** 保存する。失敗したら元の値に戻して投げ直す */
export async function setExpressiveness(level: Expressiveness): Promise<void> {
  const previous = useExpressivenessStore.getState().level;
  useExpressivenessStore.setState({ level });
  try {
    await runtimeApi.setExpressiveness(level);
  } catch (error) {
    useExpressivenessStore.setState({ level: previous });
    throw error;
  }
}

/** フックの外でいまの値を読む（音を鳴らす直前など） */
export function currentExpressiveness(): Expressiveness {
  return useExpressivenessStore.getState().level;
}

export function useExpressiveness(): Expressiveness {
  return useExpressivenessStore((state) => state.level);
}
