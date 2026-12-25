// 取得元ごとの単位を「残りの百分率（0〜100）」へそろえる。向き（使用か残りか）と尺度（0〜1 か 0〜100 か）を
// 関数名で固定し、呼び出し側で計算しない。範囲外は 0〜100 に収め、数でない値は null（不明）にする。
// 例: 使用率25%に相当する入力は、Claude SDK 0.25・Codex 25・agy 0.75 で、どれも残り75。

import { backendAuthMode } from '../backends/auth-mode.ts';
import type { QuotaPeriod, QuotaReading, QuotaState } from '../protocol-quota.ts';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
/** 整数の百分率（表示も整数。Rust は u8 で受ける） */
const clampPercent = (value: number): number => Math.min(100, Math.max(0, Math.round(value)));

/** 使用割合 0〜1（Claude SDK の utilization） → 残り% */
export function remainingFromUsedFraction(value: unknown): number | null {
  return finite(value) ? clampPercent((1 - value) * 100) : null;
}

/** 使用率 0〜100（Codex の usedPercent・Claude の statusLine） → 残り% */
export function remainingFromUsedPercent(value: unknown): number | null {
  return finite(value) ? clampPercent(100 - value) : null;
}

/** 残り割合 0〜1（agy の remaining_fraction） → 残り% */
export function remainingFromRemainingFraction(value: unknown): number | null {
  return finite(value) ? clampPercent(value * 100) : null;
}

/** 残り% 0〜100（Codex の individualLimit.remainingPercent） → 残り% */
export function remainingFromRemainingPercent(value: unknown): number | null {
  return finite(value) ? clampPercent(value) : null;
}

/** Unix 秒 → Unix ミリ秒（0 以下や数でない値は不明） */
export function millisFromUnixSeconds(value: unknown): number | null {
  return finite(value) && value > 0 ? Math.round(value * 1000) : null;
}

/** ISO 8601 の文字列 → Unix ミリ秒（1970年など 0 以下は「回復の予定なし」として不明） */
export function millisFromIso(value: unknown): number | null {
  if (typeof value !== 'string' || value === '') return null;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** 枠の長さ（分） → 種類。5時間・1日・1週間・30日前後だけを名前にし、ほかは other */
export function periodFromMinutes(minutes: unknown): QuotaPeriod {
  if (!finite(minutes)) return 'other';
  if (minutes === 300) return 'five_hour';
  if (minutes === 1440) return 'daily';
  if (minutes === 10_080) return 'weekly';
  if (minutes >= 28 * 1440 && minutes <= 31 * 1440) return 'monthly';
  return 'other';
}

/** 同じログインを表すキー: バックエンドと認証方式（この PC では方式ごとにログインは1つ） */
export function quotaAccount(backend: string): string {
  return `${backend}:${backendAuthMode(backend)}`;
}

/** 値のない読み取り（状態だけ）。account は呼び出し側で決める */
export function emptyReading(
  backend: string,
  account: string,
  state: QuotaState,
  detail = '',
  now = Date.now(),
): QuotaReading {
  return { backend, account, state, detail, plan: null, windows: [], tokens: null, observedAt: now };
}

/** 秘密（キーなど）を文面から伏せる。空の秘密は伏せない */
export function redact(text: string, secrets: readonly string[]): string {
  return secrets.reduce((acc, secret) => (secret ? acc.split(secret).join('[REDACTED]') : acc), text).slice(0, 300);
}
