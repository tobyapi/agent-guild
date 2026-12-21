// quota 要求の処理: readQuota を持つアダプタの利用枠を並べて読む。1つが失敗・時間切れでもほかは返す。

import { errorMessage } from '../log.ts';
import type { BackendAdapter } from '../backends/types.ts';
import type { QuotaReading } from '../protocol-quota.ts';
import { emptyReading, quotaAccount } from './units.ts';

/** 1つのバックエンドの読み取りを待つ上限（agy は冷えた起動で数秒、Codex は app-server の起動を含む） */
export const QUOTA_READ_TIMEOUT_MS = 40_000;

async function readOne(adapter: BackendAdapter, signal: AbortSignal, timeoutMs: number): Promise<QuotaReading | null> {
  const { readQuota } = adapter;
  if (!readQuota) return null;
  const id = adapter.info().id;
  const limit = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  const stopped = new Promise<never>((_, reject) => {
    limit.addEventListener('abort', () => reject(new Error('timeout')), { once: true });
  });
  try {
    return await Promise.race([readQuota(limit), stopped]);
  } catch (error) {
    return emptyReading(id, quotaAccount(id), 'error', errorMessage(error).slice(0, 300));
  }
}

export async function readQuotas(
  adapters: readonly BackendAdapter[],
  signal: AbortSignal,
  timeoutMs = QUOTA_READ_TIMEOUT_MS,
): Promise<QuotaReading[]> {
  const readings = await Promise.all(adapters.map((adapter) => readOne(adapter, signal, timeoutMs)));
  return readings.filter((reading): reading is QuotaReading => reading !== null);
}
