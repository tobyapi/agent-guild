// 利用枠（Snapshot.quotas）と、その読み直し。値は state-changed のあとのスナップショットで届く。
import { create } from 'zustand';
import type { QuotaReading } from '@/shared/types/domain';
import { runtimeApi } from './api';

interface QuotaStoreState {
  quotas: QuotaReading[];
  /** 読み直しの完了を待っている */
  refreshing: boolean;
  /** 最後に読み直しを始めた時刻（Unix ミリ秒。まだなら null） */
  refreshedAt: number | null;
}

export const useQuotaStore = create<QuotaStoreState>()(() => ({ quotas: [], refreshing: false, refreshedAt: null }));

export function applyQuotas(quotas: QuotaReading[]): void {
  if (useQuotaStore.getState().quotas !== quotas) useQuotaStore.setState({ quotas });
}

export function lastQuotaRefresh(): number | null {
  return useQuotaStore.getState().refreshedAt;
}

/** 読み直してもらう（同時には1回だけ）。終わったら最新のスナップショットから値を取り込む */
export async function refreshQuotas(now = Date.now()): Promise<void> {
  if (useQuotaStore.getState().refreshing) return;
  useQuotaStore.setState({ refreshing: true, refreshedAt: now });
  try {
    await runtimeApi.refreshQuotas();
    applyQuotas((await runtimeApi.snapshot()).quotas);
  } finally {
    useQuotaStore.setState({ refreshing: false });
  }
}
