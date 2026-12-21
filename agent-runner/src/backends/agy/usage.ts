// agy の利用枠: `agy usage --json`（1.5.22 以降。対話のログインを開かない読み取りだけのコマンド）の応答を読む。
// 応答の command.data.groups[].buckets[] の remaining_fraction は「残り割合 0〜1」、reset_time は ISO 8601。
// disabled の枠は上限なしなので数えない（使っていない枠に見せない）。

import { object, type Item } from '../api/json.ts';
import type { QuotaPeriod, QuotaReading, QuotaWindow } from '../../protocol-quota.ts';
import { emptyReading, millisFromIso, remainingFromRemainingFraction } from '../../quota/units.ts';

const PERIODS: Record<string, QuotaPeriod> = {
  '5h': 'five_hour',
  weekly: 'weekly',
  daily: 'daily',
  monthly: 'monthly',
};
const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

function bucketWindow(raw: unknown, group: string, siblings: number): QuotaWindow | null {
  if (!object(raw) || raw.disabled === true) return null;
  const remainingPercent = remainingFromRemainingFraction(raw.remaining_fraction);
  if (remainingPercent === null) return null;
  const name = text(raw.name);
  return {
    period: PERIODS[text(raw.window) ?? ''] ?? 'other',
    // 同じグループに枠が複数あるときだけ枠の名前を添える
    label: siblings > 1 && name ? `${group} · ${name}` : group,
    remainingPercent,
    resetsAt: millisFromIso(raw.reset_time),
    limited: remainingPercent === 0,
  };
}

function groupWindows(group: unknown): QuotaWindow[] {
  if (!object(group)) return [];
  const name = text(group.name) ?? '';
  const buckets = Array.isArray(group.buckets) ? group.buckets.filter((b) => object(b) && b.disabled !== true) : [];
  return buckets.map((b) => bucketWindow(b, name, buckets.length)).filter((w): w is QuotaWindow => w !== null);
}

/** 成功した usage の応答だけを読む。読めなければ null（失敗の文面は agyErrorText） */
export function parseAgyUsage(envelope: Item, account: string, now: number): QuotaReading | null {
  if (envelope.status !== 'SUCCESS' || !object(envelope.command) || envelope.command.name !== 'usage') return null;
  const data = envelope.command.data;
  if (!object(data) || !Array.isArray(data.groups)) return null;
  const windows = data.groups.flatMap(groupWindows);
  return {
    ...emptyReading('agy', account, windows.length > 0 ? 'ok' : 'unknown', '', now),
    windows,
  };
}

/** 出力の中の JSON の行（前後にログが混じっても読む）。見つからなければ空 */
export function agyEnvelopes(stdout: string): Item[] {
  return stdout.split('\n').flatMap((line) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) return [];
    try {
      const value: unknown = JSON.parse(trimmed);
      return object(value) ? [value] : [];
    } catch {
      return [];
    }
  });
}

/** {"status":"ERROR","error":"…"} の文面 */
export function agyErrorText(envelopes: readonly Item[]): string | null {
  for (const envelope of envelopes) if (envelope.status === 'ERROR') return text(envelope.error);
  return null;
}
