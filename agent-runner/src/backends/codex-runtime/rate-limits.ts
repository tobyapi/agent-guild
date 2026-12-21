// Codex App Server の利用枠（account/rateLimits/read の応答と account/rateLimits/updated の通知）を QuotaReading にする。
// usedPercent は使用率 0〜100、resetsAt は Unix 秒、windowDurationMins は枠の長さ（分）。ChatGPT の内部 API は使わない。

import { object, type Item } from '../api/json.ts';
import { publishQuota } from '../../quota/hub.ts';
import type { QuotaReading, QuotaTokens, QuotaWindow } from '../../protocol-quota.ts';
import {
  millisFromUnixSeconds,
  periodFromMinutes,
  remainingFromRemainingPercent,
  remainingFromUsedPercent,
} from '../../quota/units.ts';

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

function window(raw: unknown, label: string, limited: boolean): QuotaWindow | null {
  if (!object(raw)) return null;
  const remainingPercent = remainingFromUsedPercent(raw.usedPercent);
  if (remainingPercent === null) return null;
  return {
    period: periodFromMinutes(raw.windowDurationMins),
    label,
    remainingPercent,
    resetsAt: millisFromUnixSeconds(raw.resetsAt),
    limited: limited && remainingPercent === 0,
  };
}

/** 1つの RateLimitSnapshot の枠（primary・secondary と、通常枠がないときの席ごとの上限） */
export function codexWindows(snapshot: Item, label = ''): QuotaWindow[] {
  const limited = text(snapshot.rateLimitReachedType) !== null;
  const windows = [window(snapshot.primary, label, limited), window(snapshot.secondary, label, limited)];
  const individual = snapshot.individualLimit;
  if (object(individual)) {
    const remainingPercent = remainingFromRemainingPercent(individual.remainingPercent);
    if (remainingPercent !== null)
      windows.push({
        period: 'monthly',
        label,
        remainingPercent,
        resetsAt: millisFromUnixSeconds(individual.resetsAt),
        limited: false,
      });
  }
  return windows.filter((item): item is QuotaWindow => item !== null);
}

/** rateLimitsByLimitId を優先し、なければ rateLimits（1つの枠）。codex 以外の枠は limitName で区別する */
function allWindows(response: Item): QuotaWindow[] {
  const byId = response.rateLimitsByLimitId;
  if (object(byId) && Object.keys(byId).length > 0) {
    return Object.entries(byId).flatMap(([id, snapshot]) =>
      object(snapshot) ? codexWindows(snapshot, id === 'codex' ? '' : (text(snapshot.limitName) ?? id)) : [],
    );
  }
  return object(response.rateLimits) ? codexWindows(response.rateLimits) : [];
}

/** account/usage/read の応答（今日の日別トークン）。なければ null */
export function codexTokens(usage: Item | null, now: number): QuotaTokens | null {
  if (!usage || !Array.isArray(usage.dailyUsageBuckets)) return null;
  const buckets: unknown[] = usage.dailyUsageBuckets;
  const local = new Date(now);
  const pad = (value: number) => String(value).padStart(2, '0');
  // 日付の区切りが UTC か地方時かは未確認なので、どちらの「今日」も受け付ける
  const today = [
    `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}`,
    local.toISOString().slice(0, 10),
  ];
  const bucket = buckets.find(
    (item) => object(item) && typeof item.startDate === 'string' && today.includes(item.startDate.slice(0, 10)),
  );
  const total = object(bucket) && typeof bucket.tokens === 'number' ? bucket.tokens : 0;
  return { scope: 'today', inputTokens: null, outputTokens: null, totalTokens: total };
}

export function codexReading(account: string, limits: Item, usage: Item | null, now: number): QuotaReading {
  const windows = allWindows(limits);
  const snapshot = object(limits.rateLimits) ? limits.rateLimits : {};
  return {
    backend: 'codex',
    account,
    state: windows.length > 0 ? 'ok' : 'unknown',
    detail: '',
    plan: text(snapshot.planType),
    windows,
    tokens: codexTokens(usage, now),
    observedAt: now,
  };
}

/** 通知は部分更新: 届いた枠（同じ長さ・名前）だけを置き換え、ほかは前の値を残す */
export function mergeCodexUpdate(previous: QuotaReading, notification: Item, now: number): QuotaReading {
  const snapshot = object(notification.rateLimits) ? notification.rateLimits : null;
  if (!snapshot) return previous;
  const id = text(snapshot.limitId);
  const label = id === null || id === 'codex' ? '' : (text(snapshot.limitName) ?? id);
  const fresh = codexWindows(snapshot, label);
  if (fresh.length === 0) return previous;
  const same = (a: QuotaWindow, b: QuotaWindow) => a.period === b.period && a.label === b.label;
  const kept = previous.windows.filter((old) => !fresh.some((item) => same(old, item)));
  return {
    ...previous,
    state: 'ok',
    plan: text(snapshot.planType) ?? previous.plan,
    windows: [...kept, ...fresh],
    observedAt: now,
  };
}

let latest: QuotaReading | null = null;

/** 最後に読んだ Codex の利用枠（読み直しのたびに置き換える） */
export function rememberCodexReading(reading: QuotaReading): QuotaReading {
  latest = reading;
  return reading;
}

/** 実行中の account/rateLimits/updated を前の値に合わせて送る（読み取りの前で前の値がなければ、届いた枠だけで作る） */
export function observeCodexRateLimits(params: Item, account: string, now = Date.now()): void {
  const base = latest?.account === account ? latest : codexReading(account, {}, null, now);
  const merged = mergeCodexUpdate(base, params, now);
  if (merged !== base) publishQuota(rememberCodexReading(merged));
}
