// モックの利用枠（Snapshot.quotas）。contracts/ipc/snapshot.json の例と同じ形。数値・時刻は架空。
import type { QuotaReading } from '@/shared/types/domain';

const HOUR = 60 * 60 * 1000;

export function mockQuotas(now: number): QuotaReading[] {
  return [
    {
      backend: 'claude',
      account: 'claude:desktop',
      state: 'ok',
      detail: '',
      plan: null,
      windows: [
        { period: 'five_hour', label: '', remainingPercent: 64, resetsAt: now + 3 * HOUR, limited: false },
        { period: 'weekly', label: '', remainingPercent: 18, resetsAt: now + 80 * HOUR, limited: false },
      ],
      tokens: null,
      observedAt: now,
    },
    {
      backend: 'ollama',
      account: 'ollama:local',
      state: 'local',
      detail: '',
      plan: null,
      windows: [],
      tokens: { scope: 'since_start', inputTokens: 2000, outputTokens: 300, totalTokens: 2300 },
      observedAt: now,
    },
  ];
}
