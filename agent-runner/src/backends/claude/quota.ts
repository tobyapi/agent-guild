// Claude の利用枠は、Agent SDK が会話中に知らせる rate_limit_event（claude.ai の契約の利用者だけ）からだけ作る。
// ログイン情報（OAuth トークン）を読んだり、非公開の窓口に問い合わせたりはしない。知らせが来る前は unknown。
// utilization は使用割合 0〜1、resetsAt は Unix 秒。statusLine の値は対話端末だけのもので、SDK の実行では受け取らない。

import type { QuotaPeriod, QuotaReading, QuotaWindow } from '../../protocol-quota.ts';
import { publishQuota } from '../../quota/hub.ts';
import { emptyReading, millisFromUnixSeconds, quotaAccount, remainingFromUsedFraction } from '../../quota/units.ts';
import { backendAuthMode } from '../auth-mode.ts';

const ID = 'claude';

/** rateLimitType → 枠の長さと名前（週の枠のうちモデル別のものは名前で区別する） */
const TYPES: Record<string, { period: QuotaPeriod; label: string }> = {
  five_hour: { period: 'five_hour', label: '' },
  seven_day: { period: 'weekly', label: '' },
  seven_day_opus: { period: 'weekly', label: 'Opus' },
  seven_day_sonnet: { period: 'weekly', label: 'Sonnet' },
  seven_day_overage_included: { period: 'weekly', label: 'overage' },
  overage: { period: 'other', label: 'overage' },
};

interface ClaudeRateLimitInfo {
  status?: unknown;
  resetsAt?: unknown;
  rateLimitType?: unknown;
  utilization?: unknown;
}

/** 種類ごとに最後に届いた枠（同じ種類は上書き） */
const windows = new Map<string, QuotaWindow>();
let observedAt = 0;
let observedAccount = '';

/** 1件の知らせを枠にする。種類が分からない・状態が読めない知らせは null */
export function claudeWindow(info: ClaudeRateLimitInfo): { key: string; window: QuotaWindow } | null {
  const key = typeof info.rateLimitType === 'string' ? info.rateLimitType : null;
  const status = info.status;
  if (key === null || (status !== 'allowed' && status !== 'allowed_warning' && status !== 'rejected')) return null;
  const type = TYPES[key] ?? { period: 'other' as const, label: key.slice(0, 40) };
  const limited = status === 'rejected';
  return {
    key,
    window: {
      ...type,
      // 率が来ない知らせもある。止められているなら残り0、そうでなければ不明
      remainingPercent: remainingFromUsedFraction(info.utilization) ?? (limited ? 0 : null),
      resetsAt: millisFromUnixSeconds(info.resetsAt),
      limited,
    },
  };
}

/** いまの Claude の利用枠（API キーの方式は契約の枠の対象外。知らせが来る前は unknown） */
export function claudeQuota(now = Date.now()): QuotaReading {
  const account = quotaAccount(ID);
  if (backendAuthMode(ID) === 'api') return emptyReading(ID, account, 'unsupported', '', now);
  if (observedAccount !== account || windows.size === 0) return emptyReading(ID, account, 'unknown', '', now);
  return { ...emptyReading(ID, account, 'ok', '', observedAt), windows: [...windows.values()] };
}

/** rate_limit_event を受け取ったら記録して送る */
export function observeClaudeRateLimit(info: ClaudeRateLimitInfo, now = Date.now()): void {
  const parsed = claudeWindow(info);
  if (!parsed) return;
  const account = quotaAccount(ID);
  if (observedAccount !== account) windows.clear();
  observedAccount = account;
  windows.set(parsed.key, parsed.window);
  observedAt = now;
  publishQuota(claudeQuota(now));
}

/** テスト用: 記録を消す */
export function resetClaudeQuota(): void {
  windows.clear();
  observedAt = 0;
  observedAccount = '';
}
