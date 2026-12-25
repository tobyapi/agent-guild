import { describe, expect, it } from 'vitest';
import type { QuotaReading, QuotaWindow } from '@/shared/types/domain';
import {
  isLow,
  LOW_REMAINING_PERCENT,
  POLL_INTERVAL_MS,
  RESUME_STALE_MS,
  sharedAgentCount,
  shouldRefresh,
  tightestWindow,
  uniqueAccounts,
} from './quota';

const window = (remainingPercent: number | null, resetsAt: number | null = null): QuotaWindow => ({
  period: 'weekly',
  label: '',
  remainingPercent,
  resetsAt,
  limited: false,
});

const reading = (backend: string, windows: QuotaWindow[], extra: Partial<QuotaReading> = {}): QuotaReading => ({
  backend,
  account: `${backend}:desktop`,
  state: 'ok',
  detail: '',
  plan: null,
  windows,
  tokens: null,
  observedAt: 1,
  ...extra,
});

describe('残りの判定（値は残り%。使用率ではない）', () => {
  it('20%以下だけを目立たせる', () => {
    expect(LOW_REMAINING_PERCENT).toBe(20);
    expect(isLow(window(20))).toBe(true);
    expect(isLow(window(21))).toBe(false);
    expect(isLow(window(0))).toBe(true);
    expect(isLow(window(null))).toBe(false);
  });

  it('残り82%（使用18%）は目立たせない: 使用率を残りとして読まない', () => {
    expect(isLow(window(82))).toBe(false);
  });

  it('いちばん残りの少ない枠を選び、同じなら回復の早いほう', () => {
    const readings = [
      reading('claude', [window(64), window(40, 2000)]),
      reading('codex', [window(18, 5000), window(18, 3000)]),
      reading('agy', [window(null)]),
    ];
    expect(tightestWindow(readings)).toEqual({ reading: readings[1], window: window(18, 3000) });
  });

  it('値のない状態・対象外のバックエンドは選ばない', () => {
    const readings = [
      reading('claude', [window(5)], { state: 'error' }),
      reading('codex', [window(50)]),
      reading('agy', [window(10)]),
    ];
    expect(tightestWindow(readings, new Set(['claude', 'codex']))?.reading.backend).toBe('codex');
    expect(tightestWindow([reading('claude', [], { state: 'unknown' })])).toBeNull();
  });
});

describe('同じログインは1つに数える', () => {
  it('同じ account は新しいほうだけを残す', () => {
    const old = reading('codex', [window(50)], { observedAt: 1 });
    const fresh = reading('codex', [window(40)], { observedAt: 2 });
    expect(uniqueAccounts([old, fresh, reading('claude', [])]).map((r) => r.observedAt)).toEqual([2, 1]);
  });

  it('共有の人数はそのバックエンドのエージェントの数（枠は1つのまま）', () => {
    expect(sharedAgentCount(reading('codex', []), ['codex', 'claude', 'codex'])).toBe(2);
  });
});

describe('読み直しの時機', () => {
  it('15分ごと・起動時は読み、復帰時は前回から5分以上たったときだけ', () => {
    expect(POLL_INTERVAL_MS).toBe(15 * 60_000);
    expect(RESUME_STALE_MS).toBe(5 * 60_000);
    expect(shouldRefresh('mount', 0, null)).toBe(true);
    expect(shouldRefresh('interval', 1000, 999)).toBe(true);
    expect(shouldRefresh('resume', RESUME_STALE_MS - 1, 0)).toBe(false);
    expect(shouldRefresh('resume', RESUME_STALE_MS, 0)).toBe(true);
    expect(shouldRefresh('resume', 1, null)).toBe(true);
  });
});
