// 利用枠の表示の規則（純粋な関数）。値は「残り%」（0〜100 の整数）で届くので、ここでは向きも尺度も変えない。
import type { Language, QuotaReading, QuotaWindow } from '@/shared/types/domain';

/** これ以下の残りは目立たせる */
export const LOW_REMAINING_PERCENT = 20;
/** 表示中に読み直す間隔 */
export const POLL_INTERVAL_MS = 15 * 60_000;
/** 画面に戻ったとき、前回からこれ以上たっていれば読み直す */
export const RESUME_STALE_MS = 5 * 60_000;

export type RefreshReason = 'mount' | 'interval' | 'resume';

/** 読み直すか。起動時と15分ごとは読む。復帰時は前回から5分以上たったときだけ */
export function shouldRefresh(reason: RefreshReason, now: number, last: number | null): boolean {
  if (reason !== 'resume') return true;
  return last === null || now - last >= RESUME_STALE_MS;
}

export function isLow(window: Pick<QuotaWindow, 'remainingPercent'>): boolean {
  return window.remainingPercent !== null && window.remainingPercent <= LOW_REMAINING_PERCENT;
}

export interface TightWindow {
  reading: QuotaReading;
  window: QuotaWindow;
}

/** 回復時刻の早い順（不明は後ろ） */
const resetOrder = (a: QuotaWindow, b: QuotaWindow) => (a.resetsAt ?? Infinity) - (b.resetsAt ?? Infinity);

/** 残りの分かる枠のうち、いちばん残りの少ないもの（同じなら回復の早いほう）。backends を渡すとそれに絞る */
export function tightestWindow(readings: readonly QuotaReading[], backends?: ReadonlySet<string>): TightWindow | null {
  let best: TightWindow | null = null;
  for (const reading of readings) {
    if (reading.state !== 'ok' || (backends && !backends.has(reading.backend))) continue;
    for (const window of reading.windows) if (tighter(window, best?.window)) best = { reading, window };
  }
  return best;
}

/** a のほうが残りが少ない（同じなら回復が早い）か。残りの分からない枠は選ばない */
function tighter(a: QuotaWindow, b: QuotaWindow | undefined): boolean {
  if (a.remainingPercent === null) return false;
  if (!b || b.remainingPercent === null) return true;
  return a.remainingPercent < b.remainingPercent || (a.remainingPercent === b.remainingPercent && resetOrder(a, b) < 0);
}

/** 同じログイン（account）の読み取りは1つにまとめる（新しいほうを残す） */
export function uniqueAccounts(readings: readonly QuotaReading[]): QuotaReading[] {
  const byAccount = new Map<string, QuotaReading>();
  for (const reading of readings) {
    const previous = byAccount.get(reading.account);
    if (!previous || previous.observedAt <= reading.observedAt) byAccount.set(reading.account, reading);
  }
  return [...byAccount.values()];
}

/** そのバックエンドを使うエージェントの人数（同じログインを共有する。枠は1つ） */
export function sharedAgentCount(reading: QuotaReading, agentBackends: readonly string[]): number {
  return agentBackends.filter((backend) => backend === reading.backend).length;
}

/** 回復時刻: 今日なら時刻だけ、それ以外は曜日と時刻（例「金 10:00」） */
export function formatReset(at: number, now: number, language: Language): string {
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString();
  const options: Intl.DateTimeFormatOptions = sameDay
    ? { hour: 'numeric', minute: '2-digit' }
    : { weekday: 'short', hour: 'numeric', minute: '2-digit' };
  return new Intl.DateTimeFormat(language, options).format(at);
}

export function formatTokens(value: number | null, language: Language): string {
  return value === null ? '–' : new Intl.NumberFormat(language, { notation: 'compact' }).format(value);
}
